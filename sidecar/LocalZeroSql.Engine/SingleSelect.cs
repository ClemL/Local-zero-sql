namespace LocalZeroSql.Engine;

/// <summary>
/// Recognizes a batch that is one SELECT and nothing else, which is safe to cancel once enough rows are read.
/// Cancelling any other batch could skip statements after the SELECT, including writes.
/// </summary>
public static class SingleSelect
{
    // Words that can start another statement. Some are also valid inside a SELECT (FETCH NEXT, a column called
    // Get); treating those as another statement only means reading more rows than needed.
    private static readonly HashSet<string> OtherStatements = new(StringComparer.OrdinalIgnoreCase)
    {
        "ADD", "ALTER", "BACKUP", "BEGIN", "BREAK", "BULK", "CHECKPOINT", "CLOSE", "COMMIT", "CONTINUE", "CREATE",
        "DBCC", "DEALLOCATE", "DECLARE", "DELETE", "DENY", "DISABLE", "DROP", "ENABLE", "EXEC", "EXECUTE",
        "FETCH", "GET", "GOTO", "GRANT", "IF", "INSERT", "KILL", "MERGE", "MOVE", "OPEN", "PRINT", "RAISERROR",
        "READTEXT", "RECEIVE", "RECONFIGURE", "RESTORE", "RETURN", "REVERT", "REVOKE", "ROLLBACK", "SAVE", "SEND",
        "SET", "SETUSER", "SHUTDOWN", "THROW", "TRUNCATE", "UPDATE", "UPDATETEXT", "USE", "WAITFOR", "WHILE",
        "WRITETEXT",
    };

    public static bool Is(string sql)
    {
        var tokens = ReadOnlyGuard.TokenizeKeywordsAndPunctuation(sql);
        while (tokens.Count > 0 && tokens[^1] == ";")
        {
            tokens.RemoveAt(tokens.Count - 1);
        }

        if (tokens.Count == 0 || !(IsWord(tokens[0], "SELECT") || IsWord(tokens[0], "WITH")))
        {
            return false;
        }

        var depth = 0;
        var selects = 0;
        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];
            if (token == "(")
            {
                depth++;
            }
            else if (token == ")")
            {
                depth--;
            }
            else if (depth == 0)
            {
                if (token == ";" || OtherStatements.Contains(token))
                {
                    return false;
                }

                if (IsWord(token, "SELECT") && !ContinuesSetOperator(tokens, i))
                {
                    selects++;
                }
            }
        }

        return selects == 1;
    }

    private static bool ContinuesSetOperator(List<string> tokens, int select)
    {
        var previous = select - 1;
        if (previous >= 0 && IsWord(tokens[previous], "ALL"))
        {
            previous--;
        }

        return previous >= 0 &&
            (IsWord(tokens[previous], "UNION") || IsWord(tokens[previous], "EXCEPT") || IsWord(tokens[previous], "INTERSECT"));
    }

    private static bool IsWord(string token, string word) => token.Equals(word, StringComparison.OrdinalIgnoreCase);
}
