using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security;
using System.Text;
using UnityEditor;
using UnityEditor.Compilation;

namespace PearlCode
{
    /// <summary>
    /// O gerador oficial só informa a versão do C# e os geradores de código quando o editor é o Visual Studio.
    /// Sem isto, o Pearl Code aceitaria código que o Unity não compila.
    /// </summary>
    class PearlProjects : AssetPostprocessor
    {
        static Dictionary<string, Assembly> assemblies;

        static string OnGeneratedCSProject(string path, string content)
        {
            if (!PearlEditor.IsCurrent) return content;
            if (assemblies == null)
            {
                assemblies = CompilationPipeline.GetAssemblies(AssembliesType.Editor).ToDictionary(a => a.name);
                // Vale só para esta leva de projetos.
                EditorApplication.delayCall += () => assemblies = null;
            }
            if (!assemblies.TryGetValue(Path.GetFileNameWithoutExtension(path), out var assembly)) return content;

            var options = assembly.compilerOptions;
            if (!string.IsNullOrEmpty(options.LanguageVersion))
                content = content.Replace("<LangVersion>latest</LangVersion>", $"<LangVersion>{options.LanguageVersion}</LangVersion>");

            var analyzers = options.RoslynAnalyzerDllPaths ?? new string[0];
            if (analyzers.Length == 0 || content.Contains("<Analyzer ")) return content;
            var items = new StringBuilder("  <ItemGroup>\r\n");
            foreach (var analyzer in analyzers)
                items.Append($"    <Analyzer Include=\"{SecurityElement.Escape(Path.GetFullPath(analyzer))}\" />\r\n");
            items.Append("  </ItemGroup>\r\n");
            var end = content.LastIndexOf("</Project>", System.StringComparison.Ordinal);
            return end < 0 ? content : content.Insert(end, items.ToString());
        }
    }
}
