using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CueShelfTray
{
    internal class AppConfig
    {
        public string host { get; set; }
        public int port { get; set; }
        public string dataDir { get; set; }

        public AppConfig()
        {
            host = "127.0.0.1";
            port = 8787;
            dataDir = "./data";
        }
    }

    internal static class NativeMethods
    {
        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool DestroyIcon(IntPtr hIcon);
    }

    internal sealed class AddressPortDialog : Form
    {
        private readonly TextBox _hostBox;
        private readonly TextBox _portBox;

        public string SelectedHost { get; private set; }
        public int SelectedPort { get; private set; }

        public AddressPortDialog(string currentHost, int currentPort)
        {
            SelectedHost = currentHost;
            SelectedPort = currentPort;

            Text = "CueShelf - Change Address / Port";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(340, 152);
            Font = new Font("Segoe UI", 9F, FontStyle.Regular);

            Label hostLabel = new Label();
            hostLabel.Text = "Host:";
            hostLabel.Location = new Point(16, 20);
            hostLabel.Size = new Size(72, 22);
            hostLabel.TextAlign = ContentAlignment.MiddleLeft;

            _hostBox = new TextBox();
            _hostBox.Text = currentHost;
            _hostBox.Location = new Point(92, 18);
            _hostBox.Size = new Size(228, 24);

            Label portLabel = new Label();
            portLabel.Text = "Port:";
            portLabel.Location = new Point(16, 56);
            portLabel.Size = new Size(72, 22);
            portLabel.TextAlign = ContentAlignment.MiddleLeft;

            _portBox = new TextBox();
            _portBox.Text = currentPort.ToString();
            _portBox.Location = new Point(92, 54);
            _portBox.Size = new Size(100, 24);

            Label hintLabel = new Label();
            hintLabel.Text = "Range: 1..65535. Server will restart automatically.";
            hintLabel.ForeColor = Color.DimGray;
            hintLabel.Location = new Point(16, 84);
            hintLabel.Size = new Size(308, 18);

            Button okButton = new Button();
            okButton.Text = "Save && Restart";
            okButton.Location = new Point(134, 110);
            okButton.Size = new Size(104, 28);
            okButton.Click += OnSaveClick;

            Button cancelButton = new Button();
            cancelButton.Text = "Cancel";
            cancelButton.DialogResult = DialogResult.Cancel;
            cancelButton.Location = new Point(246, 110);
            cancelButton.Size = new Size(74, 28);

            Controls.Add(hostLabel);
            Controls.Add(_hostBox);
            Controls.Add(portLabel);
            Controls.Add(_portBox);
            Controls.Add(hintLabel);
            Controls.Add(okButton);
            Controls.Add(cancelButton);

            AcceptButton = okButton;
            CancelButton = cancelButton;
        }

        private void OnSaveClick(object sender, EventArgs e)
        {
            string host = (_hostBox.Text ?? string.Empty).Trim();
            if (host.Length == 0 || Uri.CheckHostName(host) == UriHostNameType.Unknown)
            {
                MessageBox.Show(
                    this,
                    "Please enter a valid host or IP address (for example 127.0.0.1 or localhost).",
                    "Invalid Host",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                _hostBox.Focus();
                return;
            }

            int port;
            if (!int.TryParse((_portBox.Text ?? string.Empty).Trim(), out port) || port < 1 || port > 65535)
            {
                MessageBox.Show(
                    this,
                    "Port must be an integer between 1 and 65535.",
                    "Invalid Port",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                _portBox.Focus();
                return;
            }

            SelectedHost = host;
            SelectedPort = port;
            DialogResult = DialogResult.OK;
            Close();
        }
    }

    internal sealed class TrayAppContext : ApplicationContext
    {
        private const string MutexName = "Local\\CueShelfTrayLauncher_v1";
        private const string ConfigFileName = "cueshelf.config.json";
        private const string RuntimeUrlFileName = ".runtime-url";
        private const int MaxStderrLines = 40;

        private readonly string _appDir;
        private readonly string _nodePath;
        private readonly string _serverEntry;
        private readonly NotifyIcon _notifyIcon;
        private readonly Icon _trayIcon;
        private readonly ToolStripMenuItem _openMenuItem;
        private readonly object _stateLock = new object();
        private readonly Queue<string> _stderrLines = new Queue<string>();

        private AppConfig _config;
        private Process _serverProcess;
        private string _shutdownToken;
        private string _currentUrl;
        private bool _intentionalStop;
        private bool _exiting;
        private bool _openBrowserOnReady;
        private bool _readyHandledForCurrentProcess;
        private readonly SynchronizationContext _uiContext;

        public TrayAppContext(string appDir, string nodePath, string serverEntry)
        {
            _appDir = appDir;
            _nodePath = nodePath;
            _serverEntry = serverEntry;
            _uiContext = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
            _config = LoadConfig(_appDir);
            _currentUrl = BuildBrowserUrl(_config.host, _config.port);

            _trayIcon = CreateTrayIcon();

            ContextMenuStrip menu = new ContextMenuStrip();
            _openMenuItem = new ToolStripMenuItem(FormatOpenMenuText(_currentUrl));
            _openMenuItem.Click += delegate { OpenCurrentUrl(); };

            ToolStripMenuItem changeAddrItem = new ToolStripMenuItem("Change Address / Port...");
            changeAddrItem.Click += delegate { ChangeAddressAndPort(); };

            ToolStripMenuItem openDataItem = new ToolStripMenuItem("Open Data Folder");
            openDataItem.Click += delegate { OpenDataFolder(); };

            ToolStripMenuItem restartItem = new ToolStripMenuItem("Restart Server");
            restartItem.Click += delegate { RestartServer(false); };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("Exit");
            exitItem.Click += delegate { ExitApp(); };

            menu.Items.Add(_openMenuItem);
            menu.Items.Add(changeAddrItem);
            menu.Items.Add(openDataItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(restartItem);
            menu.Items.Add(exitItem);

            _notifyIcon = new NotifyIcon();
            _notifyIcon.Icon = _trayIcon;
            _notifyIcon.Text = TruncateTooltip("CueShelf - Starting...");
            _notifyIcon.ContextMenuStrip = menu;
            _notifyIcon.Visible = true;
            _notifyIcon.DoubleClick += delegate { OpenCurrentUrl(); };

            StartServer(true);
        }

        private static string FormatOpenMenuText(string url)
        {
            return string.Format("Open CueShelf ({0})", url);
        }

        private static string TruncateTooltip(string text)
        {
            if (text == null)
            {
                return "CueShelf";
            }
            if (text.Length <= 63)
            {
                return text;
            }
            return text.Substring(0, 60) + "...";
        }

        private static Icon CreateTrayIcon()
        {
            using (Bitmap bmp = new Bitmap(32, 32))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                    g.Clear(Color.Transparent);

                    using (GraphicsPath path = CreateRoundedRect(new Rectangle(1, 1, 30, 30), 7))
                    using (SolidBrush bgBrush = new SolidBrush(Color.FromArgb(79, 70, 229)))
                    using (Pen borderPen = new Pen(Color.FromArgb(129, 140, 248), 1F))
                    {
                        g.FillPath(bgBrush, path);
                        g.DrawPath(borderPen, path);
                    }

                    using (Font font = new Font("Segoe UI", 12.5F, FontStyle.Bold, GraphicsUnit.Pixel))
                    using (SolidBrush textBrush = new SolidBrush(Color.White))
                    using (StringFormat format = new StringFormat())
                    {
                        format.Alignment = StringAlignment.Center;
                        format.LineAlignment = StringAlignment.Center;
                        g.DrawString("CS", font, textBrush, new RectangleF(0, 1, 32, 31), format);
                    }
                }

                IntPtr hIcon = bmp.GetHicon();
                try
                {
                    using (Icon temp = Icon.FromHandle(hIcon))
                    {
                        return (Icon)temp.Clone();
                    }
                }
                finally
                {
                    NativeMethods.DestroyIcon(hIcon);
                }
            }
        }

        private static GraphicsPath CreateRoundedRect(Rectangle rect, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            int diameter = radius * 2;
            Rectangle arc = new Rectangle(rect.Location, new Size(diameter, diameter));

            path.AddArc(arc, 180, 90);
            arc.X = rect.Right - diameter;
            path.AddArc(arc, 270, 90);
            arc.Y = rect.Bottom - diameter;
            path.AddArc(arc, 0, 90);
            arc.X = rect.Left;
            path.AddArc(arc, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static AppConfig LoadConfig(string appDir)
        {
            AppConfig cfg = new AppConfig();
            string configPath = Path.Combine(appDir, ConfigFileName);
            if (!File.Exists(configPath))
            {
                return cfg;
            }

            try
            {
                string json = File.ReadAllText(configPath, Encoding.UTF8);
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                Dictionary<string, object> dict = serializer.Deserialize<Dictionary<string, object>>(json);
                if (dict != null)
                {
                    object hostObj;
                    if (dict.TryGetValue("host", out hostObj) && hostObj is string)
                    {
                        string h = ((string)hostObj).Trim();
                        if (h.Length > 0)
                        {
                            cfg.host = h;
                        }
                    }

                    object portObj;
                    if (dict.TryGetValue("port", out portObj) && portObj != null)
                    {
                        int p;
                        if (int.TryParse(portObj.ToString(), out p) && p >= 1 && p <= 65535)
                        {
                            cfg.port = p;
                        }
                    }

                    object dataDirObj;
                    if (dict.TryGetValue("dataDir", out dataDirObj) && dataDirObj is string)
                    {
                        string d = ((string)dataDirObj).Trim();
                        if (d.Length > 0)
                        {
                            cfg.dataDir = d;
                        }
                    }
                }
            }
            catch
            {
                // Fall back to defaults on invalid JSON.
            }

            return cfg;
        }

        private void SaveConfig(AppConfig cfg)
        {
            string configPath = Path.Combine(_appDir, ConfigFileName);
            string escapedHost = EscapeJsonString(cfg.host);
            string escapedDataDir = EscapeJsonString(cfg.dataDir);
            string content = string.Format(
                "{{\r\n  \"host\": \"{0}\",\r\n  \"port\": {1},\r\n  \"dataDir\": \"{2}\"\r\n}}\r\n",
                escapedHost,
                cfg.port,
                escapedDataDir
            );
            File.WriteAllText(configPath, content, new UTF8Encoding(false));
        }

        private static string EscapeJsonString(string value)
        {
            if (value == null)
            {
                return string.Empty;
            }
            return value
                .Replace("\\", "\\\\")
                .Replace("\"", "\\\"")
                .Replace("\r", "\\r")
                .Replace("\n", "\\n")
                .Replace("\t", "\\t");
        }

        public static string ResolveDataDir(string appDir, AppConfig cfg)
        {
            string raw = (cfg != null && !string.IsNullOrEmpty(cfg.dataDir)) ? cfg.dataDir : "./data";
            if (Path.IsPathRooted(raw))
            {
                return Path.GetFullPath(raw);
            }
            return Path.GetFullPath(Path.Combine(appDir, raw));
        }

        public static string NormalizeUrlForBrowser(string url)
        {
            if (string.IsNullOrEmpty(url))
            {
                return "http://127.0.0.1:8787";
            }

            try
            {
                Uri uri = new Uri(url.Trim());
                string host = uri.Host;
                if (host == "0.0.0.0" || host == "::" || host == "[::]")
                {
                    return string.Format("{0}://127.0.0.1:{1}", uri.Scheme, uri.Port);
                }
                if (host.Contains(":") && !host.StartsWith("["))
                {
                    return string.Format("{0}://[{1}]:{2}", uri.Scheme, host, uri.Port);
                }
                return string.Format("{0}://{1}:{2}", uri.Scheme, host, uri.Port);
            }
            catch
            {
                return url.Trim();
            }
        }

        public static string BuildBrowserUrl(string host, int port)
        {
            string h = (host ?? "127.0.0.1").Trim();
            if (h.Length == 0 || h == "0.0.0.0" || h == "::" || h == "[::]")
            {
                h = "127.0.0.1";
            }
            else if (h.Contains(":") && !h.StartsWith("["))
            {
                h = "[" + h + "]";
            }
            return string.Format("http://{0}:{1}", h, port);
        }

        public static string ReadRuntimeUrl(string appDir)
        {
            AppConfig cfg = LoadConfig(appDir);
            string dataDir = ResolveDataDir(appDir, cfg);
            string runtimeFile = Path.Combine(dataDir, RuntimeUrlFileName);
            if (File.Exists(runtimeFile))
            {
                try
                {
                    string raw = File.ReadAllText(runtimeFile, Encoding.UTF8).Trim();
                    if (raw.Length > 0)
                    {
                        return NormalizeUrlForBrowser(raw);
                    }
                }
                catch
                {
                    // Ignore read error and fall back to config.
                }
            }
            return BuildBrowserUrl(cfg.host, cfg.port);
        }

        private void WriteRuntimeUrl(string url)
        {
            try
            {
                string dataDir = ResolveDataDir(_appDir, _config);
                Directory.CreateDirectory(dataDir);
                string runtimeFile = Path.Combine(dataDir, RuntimeUrlFileName);
                File.WriteAllText(runtimeFile, url, new UTF8Encoding(false));
            }
            catch
            {
                // Non-fatal.
            }
        }

        private void DeleteRuntimeUrl()
        {
            try
            {
                string dataDir = ResolveDataDir(_appDir, _config);
                string runtimeFile = Path.Combine(dataDir, RuntimeUrlFileName);
                if (File.Exists(runtimeFile))
                {
                    File.Delete(runtimeFile);
                }
            }
            catch
            {
                // Non-fatal.
            }
        }

        private static string GenerateHexToken(int byteLength)
        {
            byte[] bytes = new byte[byteLength];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(bytes);
            }
            StringBuilder sb = new StringBuilder(byteLength * 2);
            for (int i = 0; i < bytes.Length; i++)
            {
                sb.Append(bytes[i].ToString("x2"));
            }
            return sb.ToString();
        }

        private void StartServer(bool openBrowserWhenReady)
        {
            lock (_stateLock)
            {
                _config = LoadConfig(_appDir);
                _shutdownToken = GenerateHexToken(16);
                _intentionalStop = false;
                _openBrowserOnReady = openBrowserWhenReady;
                _readyHandledForCurrentProcess = false;
                _stderrLines.Clear();
            }

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = _nodePath;
            psi.Arguments = "\"" + _serverEntry + "\"";
            psi.WorkingDirectory = _appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            string configPath = Path.Combine(_appDir, ConfigFileName);
            psi.EnvironmentVariables["CUESHELF_SHUTDOWN_TOKEN"] = _shutdownToken;
            psi.EnvironmentVariables["CUESHELF_CONFIG"] = configPath;
            psi.EnvironmentVariables.Remove("HOST");
            psi.EnvironmentVariables.Remove("PORT");
            psi.EnvironmentVariables.Remove("DATA_DIR");

            Process proc = new Process();
            proc.StartInfo = psi;
            proc.EnableRaisingEvents = true;
            proc.OutputDataReceived += OnServerStdout;
            proc.ErrorDataReceived += OnServerStderr;
            proc.Exited += OnServerExited;

            try
            {
                proc.Start();
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                lock (_stateLock)
                {
                    _serverProcess = proc;
                }
                UpdateTrayStatus(BuildBrowserUrl(_config.host, _config.port), "CueShelf - Starting...");
            }
            catch (Exception ex)
            {
                proc.Dispose();
                MessageBox.Show(
                    "Failed to start CueShelf server:\r\n" + ex.Message,
                    "CueShelf Error",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                ExitApp();
            }
        }

        private void OnServerStdout(object sender, DataReceivedEventArgs e)
        {
            if (string.IsNullOrEmpty(e.Data))
            {
                return;
            }

            string line = e.Data.Trim();
            const string prefix = "CUESHELF_READY ";
            if (line.StartsWith(prefix, StringComparison.Ordinal))
            {
                string rawUrl = line.Substring(prefix.Length).Trim();
                string normalizedUrl = NormalizeUrlForBrowser(rawUrl);

                bool shouldCheck = false;
                bool openBrowser = false;
                lock (_stateLock)
                {
                    if (!_readyHandledForCurrentProcess)
                    {
                        _readyHandledForCurrentProcess = true;
                        _currentUrl = normalizedUrl;
                        shouldCheck = true;
                        openBrowser = _openBrowserOnReady;
                    }
                }

                if (shouldCheck)
                {
                    WriteRuntimeUrl(normalizedUrl);
                    PostToUi(delegate
                    {
                        UpdateTrayStatus(normalizedUrl, "CueShelf - " + normalizedUrl);
                    });

                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        WaitForHealth(normalizedUrl, 5000);
                        if (openBrowser && !_exiting)
                        {
                            PostToUi(delegate { OpenUrl(normalizedUrl); });
                        }
                    });
                }
            }
        }

        private void OnServerStderr(object sender, DataReceivedEventArgs e)
        {
            if (string.IsNullOrEmpty(e.Data))
            {
                return;
            }

            lock (_stateLock)
            {
                if (_stderrLines.Count >= MaxStderrLines)
                {
                    _stderrLines.Dequeue();
                }
                _stderrLines.Enqueue(e.Data);
            }
        }

        private void OnServerExited(object sender, EventArgs e)
        {
            Process exitedProc = sender as Process;
            bool unexpected = false;
            int exitCode = 0;
            string stderrText = string.Empty;

            lock (_stateLock)
            {
                if (exitedProc != null && _serverProcess != exitedProc)
                {
                    return;
                }

                if (exitedProc != null)
                {
                    try
                    {
                        exitCode = exitedProc.ExitCode;
                    }
                    catch
                    {
                        exitCode = -1;
                    }
                }

                if (!_intentionalStop && !_exiting)
                {
                    unexpected = true;
                    if (_stderrLines.Count > 0)
                    {
                        stderrText = string.Join("\r\n", _stderrLines.ToArray());
                    }
                }
            }

            if (unexpected)
            {
                DeleteRuntimeUrl();
                PostToUi(delegate
                {
                    UpdateTrayStatus(_currentUrl, "CueShelf - Stopped");
                    string details = string.IsNullOrEmpty(stderrText)
                        ? "No stderr output was captured."
                        : stderrText;
                    MessageBox.Show(
                        string.Format(
                            "CueShelf server stopped unexpectedly (exit code {0}).\r\n\r\n{1}",
                            exitCode,
                            details
                        ),
                        "CueShelf Server Error",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                });
            }
        }

        private static void WaitForHealth(string baseUrl, int timeoutMs)
        {
            string healthUrl = baseUrl.TrimEnd('/') + "/api/health";
            DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);

            while (DateTime.UtcNow < deadline)
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(healthUrl);
                    req.Method = "GET";
                    req.Timeout = 500;
                    req.ReadWriteTimeout = 500;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        if ((int)resp.StatusCode == 200)
                        {
                            return;
                        }
                    }
                }
                catch
                {
                    Thread.Sleep(150);
                }
            }
        }

        private void StopServerSync()
        {
            Process proc;
            string url;
            string token;

            lock (_stateLock)
            {
                _intentionalStop = true;
                proc = _serverProcess;
                _serverProcess = null;
                url = _currentUrl;
                token = _shutdownToken;
            }

            if (proc == null)
            {
                DeleteRuntimeUrl();
                return;
            }

            try
            {
                if (!proc.HasExited)
                {
                    SendShutdownRequest(url, token);
                    if (!proc.WaitForExit(3000))
                    {
                        try
                        {
                            proc.Kill();
                            proc.WaitForExit(1000);
                        }
                        catch
                        {
                            // Process may have already exited.
                        }
                    }
                }
            }
            catch
            {
                try
                {
                    if (!proc.HasExited)
                    {
                        proc.Kill();
                    }
                }
                catch
                {
                    // Ignore.
                }
            }
            finally
            {
                proc.Dispose();
                DeleteRuntimeUrl();
            }
        }

        private static void SendShutdownRequest(string baseUrl, string token)
        {
            if (string.IsNullOrEmpty(baseUrl) || string.IsNullOrEmpty(token))
            {
                return;
            }

            try
            {
                string shutdownUrl = baseUrl.TrimEnd('/') + "/api/internal/shutdown";
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(shutdownUrl);
                req.Method = "POST";
                req.ContentLength = 0;
                req.Timeout = 1500;
                req.ReadWriteTimeout = 1500;
                req.Headers["X-CueShelf-Shutdown-Token"] = token;
                req.Headers["Origin"] = baseUrl.TrimEnd('/');
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    resp.Close();
                }
            }
            catch
            {
                // Server will be terminated via fallback Kill() if still running.
            }
        }

        private void UpdateTrayStatus(string url, string tooltip)
        {
            _openMenuItem.Text = FormatOpenMenuText(url);
            _notifyIcon.Text = TruncateTooltip(tooltip);
        }

        private void PostToUi(Action action)
        {
            try
            {
                _uiContext.Post(delegate { action(); }, null);
            }
            catch
            {
                // Ignore if shutting down.
            }
        }

        private void OpenCurrentUrl()
        {
            string url;
            lock (_stateLock)
            {
                url = _currentUrl;
            }
            if (string.IsNullOrEmpty(url))
            {
                url = BuildBrowserUrl(_config.host, _config.port);
            }
            OpenUrl(url);
        }

        public static void OpenUrl(string url)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(url);
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Unable to open browser for " + url + ":\r\n" + ex.Message,
                    "CueShelf",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
        }

        private void OpenDataFolder()
        {
            try
            {
                string dataDir = ResolveDataDir(_appDir, _config);
                Directory.CreateDirectory(dataDir);
                ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", "\"" + dataDir + "\"");
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Unable to open data folder:\r\n" + ex.Message,
                    "CueShelf",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
        }

        private void ChangeAddressAndPort()
        {
            AppConfig current = LoadConfig(_appDir);
            using (AddressPortDialog dialog = new AddressPortDialog(current.host, current.port))
            {
                if (dialog.ShowDialog() != DialogResult.OK)
                {
                    return;
                }

                current.host = dialog.SelectedHost;
                current.port = dialog.SelectedPort;

                try
                {
                    SaveConfig(current);
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Failed to save cueshelf.config.json:\r\n" + ex.Message,
                        "CueShelf Error",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                _config = current;
                RestartServer(true);
            }
        }

        private void RestartServer(bool openBrowserWhenReady)
        {
            UpdateTrayStatus(_currentUrl, "CueShelf - Restarting...");
            StopServerSync();
            StartServer(openBrowserWhenReady);
        }

        private void ExitApp()
        {
            if (_exiting)
            {
                return;
            }
            _exiting = true;
            _notifyIcon.Visible = false;
            StopServerSync();
            _notifyIcon.Dispose();
            _trayIcon.Dispose();
            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (!_exiting)
                {
                    _exiting = true;
                    _notifyIcon.Visible = false;
                    StopServerSync();
                }
                _notifyIcon.Dispose();
                _trayIcon.Dispose();
            }
            base.Dispose(disposing);
        }

        public static string FindNodeExecutable(string appDir, out string foundVersion, out int majorVersion)
        {
            foundVersion = null;
            majorVersion = 0;

            List<string> candidates = new List<string>();
            candidates.Add(Path.Combine(appDir, "runtime", "node.exe"));

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            string[] parts = pathEnv.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                try
                {
                    string dir = parts[i].Trim().Trim('"');
                    if (dir.Length > 0)
                    {
                        candidates.Add(Path.Combine(dir, "node.exe"));
                    }
                }
                catch
                {
                    // Skip malformed PATH entry.
                }
            }

            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            if (!string.IsNullOrEmpty(programFiles))
            {
                candidates.Add(Path.Combine(programFiles, "nodejs", "node.exe"));
            }

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(localAppData))
            {
                candidates.Add(Path.Combine(localAppData, "Programs", "nodejs", "node.exe"));
            }

            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < candidates.Count; i++)
            {
                string candidate = candidates[i];
                if (!seen.Add(candidate) || !File.Exists(candidate))
                {
                    continue;
                }

                string version;
                int major;
                if (TryGetNodeVersion(candidate, out version, out major))
                {
                    foundVersion = version;
                    majorVersion = major;
                    if (major >= 22)
                    {
                        return candidate;
                    }
                }
            }

            return null;
        }

        private static bool TryGetNodeVersion(string nodePath, out string rawVersion, out int major)
        {
            rawVersion = null;
            major = 0;

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = nodePath;
                psi.Arguments = "-v";
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;

                using (Process p = Process.Start(psi))
                {
                    string output = p.StandardOutput.ReadToEnd().Trim();
                    p.WaitForExit(3000);
                    if (output.Length == 0)
                    {
                        return false;
                    }

                    rawVersion = output;
                    string cleaned = output.StartsWith("v", StringComparison.OrdinalIgnoreCase)
                        ? output.Substring(1)
                        : output;
                    string[] segments = cleaned.Split('.');
                    if (segments.Length > 0 && int.TryParse(segments[0], out major))
                    {
                        return true;
                    }
                }
            }
            catch
            {
                return false;
            }

            return false;
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    string existingUrl = ReadRuntimeUrl(appDir);
                    OpenUrl(existingUrl);
                    return;
                }

                string serverEntry = Path.Combine(appDir, "dist", "server", "index.js");
                if (!File.Exists(serverEntry))
                {
                    MessageBox.Show(
                        "Cannot find CueShelf server entrypoint:\r\n" + serverEntry + "\r\n\r\nExtract the full release archive before launching CueShelf.exe.",
                        "CueShelf Error",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                string foundVersion;
                int majorVersion;
                string nodePath = FindNodeExecutable(appDir, out foundVersion, out majorVersion);
                if (nodePath == null)
                {
                    string message = string.IsNullOrEmpty(foundVersion)
                        ? "Node.js 22 or newer was not found on this PC.\r\n\r\nPlease install Node.js 22+ from https://nodejs.org/ and launch CueShelf.exe again (or run CueShelf via Docker)."
                        : string.Format(
                            "Found Node.js {0}, but CueShelf requires Node.js 22 or newer.\r\n\r\nPlease upgrade Node.js from https://nodejs.org/ (or run CueShelf via Docker).",
                            foundVersion
                        );
                    MessageBox.Show(
                        message,
                        "CueShelf - Node.js 22+ Required",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    return;
                }

                Application.Run(new TrayAppContext(appDir, nodePath, serverEntry));
                GC.KeepAlive(mutex);
            }
        }
    }
}
