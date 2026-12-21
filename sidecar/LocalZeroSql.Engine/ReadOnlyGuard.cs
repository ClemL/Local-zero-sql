namespace LocalZeroSql.Engine;

/// <summary>
/// Static lexical guard that blocks mutating T-SQL statements in Read-Only mode
/// and detects dangerous UPDATE / DELETE statements missing a top-level WHERE clause.
/// Ignores comments (including nested block comments), string literals, and quoted/bracketed identifiers.
/// </summary>
public static class ReadOnlyGuard
{
    private static readonly HashSet<string> BlockedKeywords = new(StringComparer.OrdinalIgnoreCase)
    {
        "UPDATE",
        "DELETE",
        "DROP",
        "TRUNCATE",
        "ALTER",
        "INSERT",
        "MERGE",
        "CREATE",
        "GRANT",
        "REVOKE",
        "DENY",
        "EXEC",
        "EXECUTE",
        "BULK",
        "WRITETEXT",
        "UPDATETEXT",
        "BACKUP",
        "RESTORE",
        "KILL",
        "SHUTDOWN",
        "RECONFIGURE",
        "DBCC",
        "SP_EXECUTESQL",
    };

    private static readonly HashSet<string> StatementStarterKeywords = new(StringComparer.OrdinalIgnoreCase)
    {
        "SELECT",
        "INSERT",
        "UPDATE",
        "DELETE",
        "MERGE",
        "WITH",
        "CREATE",
        "ALTER",
        "DROP",
        "TRUNCATE",
        "DECLARE",
        "SET",
        "PRINT",
        "EXEC",
        "EXECUTE",
        "IF",
        "ELSE",
        "WHILE",
        "BEGIN",
        "END",
        "TRY",
        "CATCH",
        "RETURN",
        "USE",
        "COMMIT",
        "ROLLBACK",
    };

    public static ReadOnlyCheckResult Check(string sql)
    {
        if (string.IsNullOrWhiteSpace(sql))
        {
            return new ReadOnlyCheckResult(true);
        }

        var tokens = TokenizeKeywordsAndPunctuation(sql);
        var parenDepth = 0;
        var inSelectClause = false;
        var selectDepth = -1;

        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];

            if (token == "(")
            {
                parenDepth++;
                continue;
            }

            if (token == ")")
            {
                if (parenDepth > 0)
                {
                    parenDepth--;
                }
                if (inSelectClause && parenDepth < selectDepth)
                {
                    inSelectClause = false;
                }
                continue;
            }

            if (token == ";")
            {
                inSelectClause = false;
                continue;
            }

            if (BlockedKeywords.Contains(token))
            {
                var upper = token.ToUpperInvariant();
                return new ReadOnlyCheckResult(
                    IsAllowed: false,
                    BlockedKeyword: upper,
                    Reason: $"Read-only guard blocked mutating statement keyword '{upper}'. Disable Read-Only mode to execute write/DDL operations.");
            }

            if (token.Equals("SELECT", StringComparison.OrdinalIgnoreCase))
            {
                inSelectClause = true;
                selectDepth = parenDepth;
                continue;
            }

            if (inSelectClause && parenDepth == selectDepth)
            {
                if (token.Equals("FROM", StringComparison.OrdinalIgnoreCase) ||
                    token.Equals("UNION", StringComparison.OrdinalIgnoreCase) ||
                    token.Equals("EXCEPT", StringComparison.OrdinalIgnoreCase) ||
                    token.Equals("INTERSECT", StringComparison.OrdinalIgnoreCase))
                {
                    inSelectClause = false;
                }
                else if (token.Equals("INTO", StringComparison.OrdinalIgnoreCase))
                {
                    return new ReadOnlyCheckResult(
                        IsAllowed: false,
                        BlockedKeyword: "SELECT INTO",
                        Reason: "Read-only guard blocked 'SELECT ... INTO' because it creates a new table. Disable Read-Only mode to proceed.");
                }
            }
        }

        return new ReadOnlyCheckResult(true);
    }

    /// <summary>
    /// Detects top-level UPDATE or DELETE statements that lack a top-level WHERE clause
    /// (also ignores WHERE clauses nested inside parenthesized subqueries, and skips MERGE/ON DELETE/ON UPDATE).
    /// </summary>
    public static DangerousWriteCheckResult CheckDangerousWrites(string sql)
    {
        if (string.IsNullOrWhiteSpace(sql))
        {
            return new DangerousWriteCheckResult(false);
        }

        var tokens = TokenizeKeywordsAndPunctuation(sql);
        var depth = 0;
        var inMerge = false;
        string? activeDml = null; // "UPDATE" or "DELETE"
        var activeDmlHasWhere = false;
        var seenSetInUpdate = false;

        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];

            if (token == "(")
            {
                depth++;
                continue;
            }

            if (token == ")")
            {
                if (depth > 0)
                {
                    depth--;
                }
                continue;
            }

            if (depth > 0)
            {
                // Ignore tokens inside subqueries / CTE definitions / expressions
                continue;
            }

            if (token == ";")
            {
                if (activeDml is not null && !activeDmlHasWhere)
                {
                    return BuildMissingWhereWarning(activeDml);
                }
                activeDml = null;
                activeDmlHasWhere = false;
                seenSetInUpdate = false;
                inMerge = false;
                continue;
            }

            if (token.Equals("MERGE", StringComparison.OrdinalIgnoreCase))
            {
                if (activeDml is not null && !activeDmlHasWhere)
                {
                    return BuildMissingWhereWarning(activeDml);
                }
                activeDml = null;
                inMerge = true;
                continue;
            }

            // Inside a MERGE statement, WHEN MATCHED THEN UPDATE / DELETE is governed by ON + WHEN clauses
            if (inMerge)
            {
                continue;
            }

            var prev = i > 0 ? tokens[i - 1] : null;
            var isCascadeOrTriggerModifier =
                prev is not null &&
                (prev.Equals("ON", StringComparison.OrdinalIgnoreCase) ||
                 prev.Equals("FOR", StringComparison.OrdinalIgnoreCase) ||
                 prev.Equals("AFTER", StringComparison.OrdinalIgnoreCase) ||
                 prev.Equals("OF", StringComparison.OrdinalIgnoreCase) ||
                 prev.Equals("THEN", StringComparison.OrdinalIgnoreCase));

            if (!isCascadeOrTriggerModifier &&
                (token.Equals("UPDATE", StringComparison.OrdinalIgnoreCase) ||
                 token.Equals("DELETE", StringComparison.OrdinalIgnoreCase)))
            {
                // Check if a prior UPDATE/DELETE ended without a semicolon
                if (activeDml is not null && !activeDmlHasWhere)
                {
                    return BuildMissingWhereWarning(activeDml);
                }

                // Skip UPDATE STATISTICS
                if (token.Equals("UPDATE", StringComparison.OrdinalIgnoreCase) &&
                    i + 1 < tokens.Count &&
                    tokens[i + 1].Equals("STATISTICS", StringComparison.OrdinalIgnoreCase))
                {
                    activeDml = null;
                    continue;
                }

                activeDml = token.ToUpperInvariant();
                activeDmlHasWhere = false;
                seenSetInUpdate = false;
                continue;
            }

            if (activeDml is not null)
            {
                if (activeDml == "UPDATE" && token.Equals("SET", StringComparison.OrdinalIgnoreCase))
                {
                    seenSetInUpdate = true;
                    continue;
                }

                if (token.Equals("WHERE", StringComparison.OrdinalIgnoreCase))
                {
                    activeDmlHasWhere = true;
                    continue;
                }

                // A new top-level statement keyword (e.g. SELECT, INSERT, DECLARE, END) terminates the current DML
                // Note: SET inside UPDATE ... SET ... does NOT terminate UPDATE.
                if (StatementStarterKeywords.Contains(token) &&
                    !(activeDml == "UPDATE" && token.Equals("SET", StringComparison.OrdinalIgnoreCase) && !seenSetInUpdate))
                {
                    if (!activeDmlHasWhere)
                    {
                        return BuildMissingWhereWarning(activeDml);
                    }
                    activeDml = null;
                    activeDmlHasWhere = false;
                    seenSetInUpdate = false;
                }
            }
        }

        if (activeDml is not null && !activeDmlHasWhere)
        {
            return BuildMissingWhereWarning(activeDml);
        }

        return new DangerousWriteCheckResult(false);
    }

    private static DangerousWriteCheckResult BuildMissingWhereWarning(string statementType) =>
        new(
            IsDangerous: true,
            StatementType: statementType,
            Reason: $"Detected {statementType} statement without a WHERE clause. Executing this will modify or remove every row in the target table.");

    internal static List<string> TokenizeKeywordsAndPunctuation(string sql)
    {
        var tokens = new List<string>();
        var i = 0;
        var len = sql.Length;

        while (i < len)
        {
            var c = sql[i];

            // Skip whitespace
            if (char.IsWhiteSpace(c))
            {
                i++;
                continue;
            }

            // Single-line comment: -- ... \n
            if (c == '-' && i + 1 < len && sql[i + 1] == '-')
            {
                i += 2;
                while (i < len && sql[i] != '\n')
                {
                    i++;
                }
                continue;
            }

            // Nested multi-line block comment: /* ... */
            if (c == '/' && i + 1 < len && sql[i + 1] == '*')
            {
                i += 2;
                var depth = 1;
                while (i < len && depth > 0)
                {
                    if (sql[i] == '/' && i + 1 < len && sql[i + 1] == '*')
                    {
                        depth++;
                        i += 2;
                    }
                    else if (sql[i] == '*' && i + 1 < len && sql[i + 1] == '/')
                    {
                        depth--;
                        i += 2;
                    }
                    else
                    {
                        i++;
                    }
                }
                continue;
            }

            // Unicode string literal prefix N'...'
            if ((c == 'N' || c == 'n') && i + 1 < len && sql[i + 1] == '\'')
            {
                i += 2;
                SkipSingleQuotedLiteral(sql, ref i);
                continue;
            }

            // Single-quoted string literal '...'
            if (c == '\'')
            {
                i++;
                SkipSingleQuotedLiteral(sql, ref i);
                continue;
            }

            // Bracketed identifier [...]
            if (c == '[')
            {
                i++;
                while (i < len)
                {
                    if (sql[i] == ']')
                    {
                        if (i + 1 < len && sql[i + 1] == ']')
                        {
                            i += 2;
                            continue;
                        }
                        i++;
                        break;
                    }
                    i++;
                }
                continue;
            }

            // Double-quoted identifier "..."
            if (c == '"')
            {
                i++;
                while (i < len)
                {
                    if (sql[i] == '"')
                    {
                        if (i + 1 < len && sql[i + 1] == '"')
                        {
                            i += 2;
                            continue;
                        }
                        i++;
                        break;
                    }
                    i++;
                }
                continue;
            }

            // Punctuation relevant to statement boundaries / nesting
            if (c == '(' || c == ')' || c == ';')
            {
                tokens.Add(c.ToString());
                i++;
                continue;
            }

            // Identifier / keyword (including @vars and #temps so they don't collide with keywords)
            if (IsWordStart(c))
            {
                var start = i;
                i++;
                while (i < len && IsWordPart(sql[i]))
                {
                    i++;
                }
                var word = sql[start..i];
                // Skip variables (@x) and temp tables (#t) and member accesses (.Delete)
                if (word[0] != '@' && word[0] != '#')
                {
                    var prevNonWs = FindPrevNonWhitespace(sql, start - 1);
                    if (prevNonWs != '.')
                    {
                        tokens.Add(word);
                    }
                }
                continue;
            }

            i++;
        }

        return tokens;
    }

    private static void SkipSingleQuotedLiteral(string sql, ref int i)
    {
        var len = sql.Length;
        while (i < len)
        {
            if (sql[i] == '\'')
            {
                if (i + 1 < len && sql[i + 1] == '\'')
                {
                    i += 2;
                    continue;
                }
                i++;
                break;
            }
            i++;
        }
    }

    private static bool IsWordStart(char c) =>
        char.IsLetter(c) || c == '_' || c == '@' || c == '#';

    private static bool IsWordPart(char c) =>
        char.IsLetterOrDigit(c) || c == '_' || c == '$' || c == '#';

    private static char FindPrevNonWhitespace(string sql, int idx)
    {
        while (idx >= 0 && char.IsWhiteSpace(sql[idx]))
        {
            idx--;
        }
        return idx >= 0 ? sql[idx] : '\0';
    }
}
