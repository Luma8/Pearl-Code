using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEditor.Compilation;
using UnityEngine;

namespace PearlCode
{
    /// <summary>Copia o console para um arquivo em Library, que o Pearl Code acompanha.</summary>
    [InitializeOnLoad]
    static class PearlConsole
    {
        [Serializable]
        class Entry
        {
            /// <summary>log, warning, error; ou clear-all, clear-log e clear-compile, que apagam.</summary>
            public string type;
            public string message;
            public string stack;
            /// <summary>Só em erros de compilação.</summary>
            public string file;
            public int line;
            public int column;
        }

        const long MaxSize = 4 * 1024 * 1024;
        const int MaxPerFlush = 500;
        const string SessionKey = "PearlCode.Console";
        static readonly string LogFile = Path.Combine(PearlEditor.DataDir, "console.jsonl");
        static readonly ConcurrentQueue<Entry> Queue = new ConcurrentQueue<Entry>();
        static readonly Regex Compilation = new Regex(@"^\S.*\(\d+,\d+\): (error|warning) \w+:");
        static double nextFlush;

        static PearlConsole()
        {
            if (AssetDatabase.IsAssetImportWorkerProcess()) return;
            if (!SessionState.GetBool(SessionKey, false))
            {
                SessionState.SetBool(SessionKey, true);
                Clear("clear-all");
            }
            Application.logMessageReceivedThreaded += OnLog;
            CompilationPipeline.compilationStarted += _ => Clear("clear-compile");
            CompilationPipeline.assemblyCompilationFinished += OnCompiled;
            EditorApplication.playModeStateChanged += state =>
            {
                if (state == PlayModeStateChange.ExitingEditMode) Clear("clear-log");
            };
            EditorApplication.update += () =>
            {
                if (EditorApplication.timeSinceStartup < nextFlush) return;
                nextFlush = EditorApplication.timeSinceStartup + 0.25;
                Flush();
            };
            AssemblyReloadEvents.beforeAssemblyReload += Flush;
            EditorApplication.quitting += Flush;
        }

        static void Clear(string type) => Queue.Enqueue(new Entry { type = type });

        static void OnLog(string message, string stack, LogType type)
        {
            // Os erros de compilação já chegam por OnCompiled, com arquivo e linha separados.
            if (Compilation.IsMatch(message)) return;
            Queue.Enqueue(new Entry { type = type == LogType.Log ? "log" : type == LogType.Warning ? "warning" : "error", message = message, stack = stack });
        }

        static void OnCompiled(string assembly, CompilerMessage[] messages)
        {
            foreach (var m in messages)
                Queue.Enqueue(new Entry { type = m.type == CompilerMessageType.Error ? "error" : "warning", message = m.message, file = m.file, line = m.line, column = m.column });
        }

        static void Flush()
        {
            if (Queue.IsEmpty) return;
            var text = new StringBuilder();
            var count = 0;
            while (count < MaxPerFlush && Queue.TryDequeue(out var entry))
            {
                text.Append(JsonUtility.ToJson(entry)).Append('\n');
                count++;
            }
            // Um jogo que escreve sem parar não pode travar o Unity nem encher o disco.
            while (Queue.Count > MaxPerFlush * 4) Queue.TryDequeue(out _);
            try
            {
                Directory.CreateDirectory(PearlEditor.DataDir);
                var full = File.Exists(LogFile) && new FileInfo(LogFile).Length > MaxSize;
                using (var stream = new FileStream(LogFile, full ? FileMode.Create : FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete))
                {
                    var bytes = new UTF8Encoding(false).GetBytes(text.ToString());
                    stream.Write(bytes, 0, bytes.Length);
                }
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                // O console do próprio Unity continua funcionando; não vale interromper ninguém por isto.
            }
        }
    }
}
