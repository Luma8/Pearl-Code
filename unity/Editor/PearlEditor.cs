using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Microsoft.Unity.VisualStudio.Editor;
using Unity.CodeEditor;
using UnityEditor;
using UnityEngine;

namespace PearlCode
{
    /// <summary>Faz o Unity abrir scripts no Pearl Code, na linha certa.</summary>
    [InitializeOnLoad]
    public sealed class PearlEditor : IExternalCodeEditor
    {
        [Serializable]
        class AppInfo
        {
            public string exe;
        }

        internal static readonly string ProjectDir = Directory.GetParent(Application.dataPath).FullName;
        /// <summary>Pasta de troca com o editor. Fica em Library, que não vai para o Git.</summary>
        internal static readonly string DataDir = Path.Combine(ProjectDir, "Library", "PearlCode");
        const string AskedKey = "PearlCode.PerguntouEditor";

        static IGenerator generator;

        static PearlEditor()
        {
            if (AssetDatabase.IsAssetImportWorkerProcess()) return;
            CodeEditor.Register(Instance);
            // O outro pacote pode se registrar depois deste.
            EditorApplication.delayCall += TakePrecedence;
            if (!Application.isBatchMode) EditorApplication.delayCall += OfferOnce;
        }

        static readonly PearlEditor Instance = new PearlEditor();

        /// <summary>
        /// O pacote da Microsoft trata como VS Code qualquer programa com "Code" no caminho, inclusive o Pearl Code,
        /// e o Unity fica com o primeiro que reconhecer o programa. Este precisa vir antes na fila.
        /// </summary>
        static void TakePrecedence()
        {
            var exe = FindExe();
            if (exe == null) return;
            var ahead = new List<IExternalCodeEditor>();
            while (CodeEditor.Editor.GetCodeEditorForPath(exe) is IExternalCodeEditor other && !(other is PearlEditor) && !ahead.Contains(other))
            {
                CodeEditor.Unregister(other);
                ahead.Add(other);
            }
            foreach (var other in ahead) CodeEditor.Register(other);
        }

        internal static bool IsCurrent => CodeEditor.CurrentEditor is PearlEditor;

        // O gerador do pacote oficial da Microsoft e da Unity já conhece todos os casos de projeto.
        // O estilo SDK é o que o servidor de C# entende, mas a classe dele não é pública.
        static IGenerator Generator
        {
            get
            {
                if (generator != null) return generator;
                var type = typeof(ProjectGeneration).Assembly.GetType("Microsoft.Unity.VisualStudio.Editor.SdkStyleProjectGeneration");
                if (type == null)
                    throw new InvalidOperationException("Atualize o pacote \"Visual Studio Editor\" no Package Manager para usar o Pearl Code.");
                return generator = (IGenerator)Activator.CreateInstance(type);
            }
        }

        /// <summary>O Pearl Code grava onde está instalado; sem isso, procura no lugar padrão.</summary>
        static string FindExe()
        {
            try
            {
                var exe = JsonUtility.FromJson<AppInfo>(File.ReadAllText(Path.Combine(DataDir, "app.json"))).exe;
                if (File.Exists(exe)) return exe;
            }
            catch (Exception error) when (error is IOException || error is ArgumentException || error is UnauthorizedAccessException)
            {
            }
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var usual = Path.Combine(local, "Programs", "Pearl Code", "Pearl Code.exe");
            return File.Exists(usual) ? usual : null;
        }

        static bool SamePath(string a, string b) =>
            !string.IsNullOrEmpty(a) && !string.IsNullOrEmpty(b) &&
            string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);

        static void OfferOnce()
        {
            // A escolha de editor vale para todos os projetos do Unity nesta máquina, então a pergunta é uma só.
            if (IsCurrent || EditorPrefs.GetBool(AskedKey) || FindExe() == null) return;
            EditorPrefs.SetBool(AskedKey, true);
            if (EditorUtility.DisplayDialog("Pearl Code", "Abrir scripts no Pearl Code?\n\nVale para todos os seus projetos. Para mudar depois: Edit > Preferences > External Tools.", "Usar o Pearl Code", "Agora não"))
                UsePearlCode();
        }

        [MenuItem("Tools/Pearl Code/Usar como editor de scripts")]
        static void UsePearlCode()
        {
            var exe = FindExe();
            if (exe == null)
            {
                EditorUtility.DisplayDialog("Pearl Code", "O Pearl Code não foi encontrado. Abra este projeto nele uma vez e tente de novo.", "OK");
                return;
            }
            TakePrecedence();
            CodeEditor.SetExternalScriptEditor(exe);
            Generator.Sync();
        }

        [MenuItem("Tools/Pearl Code/Gerar projetos C# de novo")]
        static void Regenerate() => Generator.Sync();

        public CodeEditor.Installation[] Installations
        {
            get
            {
                var exe = FindExe();
                return exe == null ? Array.Empty<CodeEditor.Installation>() : new[] { new CodeEditor.Installation { Name = "Pearl Code", Path = exe } };
            }
        }

        public bool TryGetInstallationForPath(string editorPath, out CodeEditor.Installation installation)
        {
            installation = default;
            if (string.IsNullOrEmpty(editorPath)) return false;
            if (!string.Equals(Path.GetFileName(editorPath), "Pearl Code.exe", StringComparison.OrdinalIgnoreCase) && !SamePath(editorPath, FindExe())) return false;
            installation = new CodeEditor.Installation { Name = "Pearl Code", Path = editorPath };
            return true;
        }

        public void Initialize(string editorInstallationPath)
        {
        }

        public void OnGUI()
        {
            EditorGUILayout.LabelField("Gerar projetos C# também para:");
            EditorGUI.indentLevel++;
            PackageToggle(ProjectGenerationFlag.Embedded, "Pacotes do projeto");
            PackageToggle(ProjectGenerationFlag.Local, "Pacotes locais");
            PackageToggle(ProjectGenerationFlag.Registry, "Pacotes do registro");
            PackageToggle(ProjectGenerationFlag.Git, "Pacotes do Git");
            PackageToggle(ProjectGenerationFlag.BuiltIn, "Pacotes internos do Unity");
            if (GUI.Button(EditorGUI.IndentedRect(EditorGUILayout.GetControlRect(GUILayout.Width(252))), "Gerar projetos C# de novo")) Generator.Sync();
            EditorGUI.indentLevel--;
        }

        static void PackageToggle(ProjectGenerationFlag flag, string label)
        {
            var names = Generator.AssemblyNameProvider;
            var value = names.ProjectGenerationFlag.HasFlag(flag);
            if (EditorGUILayout.Toggle(label, value) != value) names.ToggleProjectGeneration(flag);
        }

        public void SyncIfNeeded(string[] addedFiles, string[] deletedFiles, string[] movedFiles, string[] movedFromFiles, string[] importedFiles) =>
            Generator.SyncIfNeeded(addedFiles.Union(deletedFiles).Union(movedFiles).Union(movedFromFiles), importedFiles);

        public void SyncAll() => Generator.Sync();

        public bool OpenProject(string path, int line, int column)
        {
            // Sem arquivo: foi usado "Open C# Project".
            if (!string.IsNullOrEmpty(path) && !Generator.IsSupportedFile(path)) return false;
            if (!Generator.HasSolutionBeenGenerated()) Generator.Sync();
            var arguments = $"\"{ProjectDir}\"";
            if (!string.IsNullOrEmpty(path)) arguments += $" \"{Path.GetFullPath(path)}:{Math.Max(1, line)}:{Math.Max(1, column)}\"";
            using (Process.Start(new ProcessStartInfo(CodeEditor.CurrentEditorInstallation, arguments) { UseShellExecute = true }))
                return true;
        }
    }
}
