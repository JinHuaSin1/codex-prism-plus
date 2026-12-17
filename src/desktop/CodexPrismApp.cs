/* Codex Prism — Native Windows Desktop Installer & Manager (GPL-3.0-only)
 * Compiles with Windows built-in .NET Framework 4.x csc.exe (C# 5.0 syntax).
 * Dual mode:
 *   - Setup mode (when embedded resource "CodexPrism.payload.zip" is present)
 *   - Installed Manager mode (lightweight copy living beside bin\codex-prism.mjs)
 */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CodexPrismDesktop
{
    static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main()
        {
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    sealed class ModernButton : Button
    {
        public Color FillNormal { get; set; }
        public Color FillHover { get; set; }
        public Color FillDisabled { get; set; }
        public Color BorderColor { get; set; }
        public int CornerRadius { get; set; }

        private bool _hover;

        public ModernButton()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            FlatStyle = FlatStyle.Flat;
            Cursor = Cursors.Hand;
            CornerRadius = 9;
            FillNormal = Color.FromArgb(30, 38, 54);
            FillHover = Color.FromArgb(40, 51, 72);
            FillDisabled = Color.FromArgb(24, 29, 40);
            BorderColor = Color.FromArgb(56, 70, 96);
            ForeColor = Color.FromArgb(236, 242, 252);
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Color.FromArgb(14, 18, 28));

            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            Color fill = !Enabled ? FillDisabled : (_hover ? FillHover : FillNormal);
            Color border = !Enabled ? Color.FromArgb(38, 46, 62) : BorderColor;
            Color textColor = !Enabled ? Color.FromArgb(110, 122, 144) : ForeColor;

            using (GraphicsPath path = RoundedRect(rect, CornerRadius))
            using (SolidBrush br = new SolidBrush(fill))
            using (Pen pen = new Pen(border, 1f))
            {
                g.FillPath(br, path);
                g.DrawPath(pen, path);
            }

            TextRenderer.DrawText(
                g,
                Text,
                Font,
                rect,
                textColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis
            );
        }

        private static GraphicsPath RoundedRect(Rectangle r, int radius)
        {
            int d = radius * 2;
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    sealed class CardPanel : Panel
    {
        public Color CardFill { get; set; }
        public Color CardBorder { get; set; }
        public int CornerRadius { get; set; }

        public CardPanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            CardFill = Color.FromArgb(20, 25, 37);
            CardBorder = Color.FromArgb(44, 54, 74);
            CornerRadius = 12;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Color.FromArgb(13, 17, 26));
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            int d = CornerRadius * 2;
            using (GraphicsPath p = new GraphicsPath())
            using (SolidBrush br = new SolidBrush(CardFill))
            using (Pen pen = new Pen(CardBorder, 1f))
            {
                p.AddArc(rect.X, rect.Y, d, d, 180, 90);
                p.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
                p.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
                p.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
                p.CloseFigure();
                g.FillPath(br, p);
                g.DrawPath(pen, p);
            }
        }
    }

    sealed class MainForm : Form
    {
        private const string PAYLOAD_RES = "CodexPrism.payload.zip";
        private const string TASK_NAME = "CodexPrismDaemon";
        private const string START_MENU_MGR = "Codex Prism 管理.lnk";
        private const string DESKTOP_SHORTCUT = "Codex (Prism).lnk";

        private static readonly Color BgWindow = Color.FromArgb(13, 17, 26);
        private static readonly Color BgCard = Color.FromArgb(20, 26, 39);
        private static readonly Color BorderSubtle = Color.FromArgb(45, 56, 78);
        private static readonly Color TextMain = Color.FromArgb(238, 243, 252);
        private static readonly Color TextMuted = Color.FromArgb(148, 162, 186);
        private static readonly Color AccentBlue = Color.FromArgb(56, 138, 246);
        private static readonly Color AccentHover = Color.FromArgb(74, 154, 255);
        private static readonly Color AccentGreen = Color.FromArgb(52, 211, 153);
        private static readonly Color AccentAmber = Color.FromArgb(245, 185, 99);
        private static readonly Color AccentRed = Color.FromArgb(244, 114, 136);

        private readonly bool _hasPayload;
        private readonly bool _hasBundledNode;
        private readonly string _appVersion;
        private volatile bool _busy;
        private string _pendingSelfDeleteDir;

        private Label _lblSubtitle;
        private Label _lblCodexVal;
        private Label _lblNodeVal;
        private Label _lblDaemonVal;
        private Label _lblTaskVal;
        private TextBox _txtPath;
        private ModernButton _btnBrowse;
        private CheckBox _chkDesktop;
        private CheckBox _chkPurge;
        private ModernButton _btnPrimary;
        private ModernButton _btnLaunch;
        private ModernButton _btnRefresh;
        private ModernButton _btnStop;
        private ModernButton _btnUninstall;
        private ModernButton _btnOpenDir;
        private ProgressBar _progress;
        private TextBox _txtLog;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        public MainForm()
        {
            _hasPayload = Assembly.GetExecutingAssembly().GetManifestResourceInfo(PAYLOAD_RES) != null;
            _hasBundledNode = HasBundledNodeInPayload();
            _appVersion = ReadAssemblyVersion();

            Text = _hasPayload
                ? ("Codex Prism 安装程序 " + (_hasBundledNode ? "(独立版 · 内置 Node)" : "(轻量版)"))
                : "Codex Prism 桌面管理";
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(640, 585);
            MinimumSize = new Size(600, 540);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgWindow;
            ForeColor = TextMain;
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Regular);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            BuildLayout();
            Shown += delegate { ApplyDarkTitleBar(); RefreshStatusAsync(); };
            FormClosed += OnMainFormClosed;
        }

        private void OnMainFormClosed(object sender, FormClosedEventArgs e)
        {
            if (string.IsNullOrEmpty(_pendingSelfDeleteDir)) return;
            try
            {
                string selfExe = Path.GetFullPath(Application.ExecutablePath);
                string dir = Path.GetFullPath(_pendingSelfDeleteDir);
                string args = "/c ping 127.0.0.1 -n 2 >nul & del /f /q \"" + selfExe + "\" >nul 2>&1 & rd \"" + dir + "\" >nul 2>&1";
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", args);
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                Process.Start(psi);
            }
            catch { }
        }

        private void ApplyDarkTitleBar()
        {
            try
            {
                int val = 1;
                DwmSetWindowAttribute(Handle, 20, ref val, sizeof(int));
                DwmSetWindowAttribute(Handle, 19, ref val, sizeof(int));
            }
            catch { }
        }

        private static string ReadAssemblyVersion()
        {
            try
            {
                object[] attrs = Assembly.GetExecutingAssembly().GetCustomAttributes(typeof(AssemblyInformationalVersionAttribute), false);
                if (attrs.Length > 0)
                {
                    return ((AssemblyInformationalVersionAttribute)attrs[0]).InformationalVersion;
                }
            }
            catch { }
            return "0.2.3";
        }

        private bool HasBundledNodeInPayload()
        {
            if (!_hasPayload) return false;
            try
            {
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(PAYLOAD_RES))
                using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        if (string.Equals(entry.FullName.Replace('\\', '/'), "runtime/node.exe", StringComparison.OrdinalIgnoreCase))
                        {
                            return true;
                        }
                    }
                }
            }
            catch { }
            return false;
        }

        private void BuildLayout()
        {
            int pad = 20;
            int innerW = ClientSize.Width - pad * 2;

            // Header
            Panel header = new Panel();
            header.Location = new Point(pad, 16);
            header.Size = new Size(innerW, 56);
            header.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            header.BackColor = BgWindow;

            Label lblTitle = new Label();
            lblTitle.Text = "Codex Prism";
            lblTitle.Font = new Font("Segoe UI Semibold", 17f, FontStyle.Bold);
            lblTitle.ForeColor = TextMain;
            lblTitle.Location = new Point(0, 0);
            lblTitle.AutoSize = true;

            Label lblBadge = new Label();
            lblBadge.Text = "v" + _appVersion + (_hasPayload ? (_hasBundledNode ? " · 内置 Node.js 独立版" : " · 轻量版 (需 Node >= 22)") : " · 管理端");
            lblBadge.Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Regular);
            lblBadge.ForeColor = Color.FromArgb(125, 200, 255);
            lblBadge.Location = new Point(156, 10);
            lblBadge.AutoSize = true;

            _lblSubtitle = new Label();
            _lblSubtitle.Text = "光学 UI · 壁纸工作室 · 像素伙伴 · Token 实体试管 · 首页用量热力图（GPL-3.0）";
            _lblSubtitle.Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Regular);
            _lblSubtitle.ForeColor = TextMuted;
            _lblSubtitle.Location = new Point(2, 34);
            _lblSubtitle.AutoSize = true;

            header.Controls.Add(lblTitle);
            header.Controls.Add(lblBadge);
            header.Controls.Add(_lblSubtitle);
            Controls.Add(header);

            // Status Card
            CardPanel statusCard = new CardPanel();
            statusCard.Location = new Point(pad, 82);
            statusCard.Size = new Size(innerW, 114);
            statusCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            statusCard.CardFill = BgCard;
            statusCard.CardBorder = BorderSubtle;

            _lblCodexVal = AddStatusRow(statusCard, "Codex 桌面端", "检测中...", 16, 14, 270);
            _lblNodeVal = AddStatusRow(statusCard, "Node.js 运行时", "检测中...", 306, 14, 270);
            _lblDaemonVal = AddStatusRow(statusCard, "Prism 守护进程", "检测中...", 16, 62, 270);
            _lblTaskVal = AddStatusRow(statusCard, "开机自启任务", "检测中...", 306, 62, 270);
            Controls.Add(statusCard);

            // Install Path & Options Card
            CardPanel pathCard = new CardPanel();
            pathCard.Location = new Point(pad, 208);
            pathCard.Size = new Size(innerW, 108);
            pathCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            pathCard.CardFill = BgCard;
            pathCard.CardBorder = BorderSubtle;

            Label lblDir = new Label();
            lblDir.Text = _hasPayload ? "安装目录（支持选择现有目录进行原地更新）" : "当前 Prism 安装目录";
            lblDir.ForeColor = TextMuted;
            lblDir.Font = new Font("Microsoft YaHei UI", 8.5f);
            lblDir.Location = new Point(16, 12);
            lblDir.AutoSize = true;

            _txtPath = new TextBox();
            _txtPath.Location = new Point(16, 36);
            _txtPath.Size = new Size(innerW - 116, 26);
            _txtPath.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            _txtPath.BackColor = Color.FromArgb(14, 18, 28);
            _txtPath.ForeColor = TextMain;
            _txtPath.BorderStyle = BorderStyle.FixedSingle;
            _txtPath.Font = new Font("Consolas", 9.5f);
            _txtPath.Text = DetectDefaultInstallDir();
            _txtPath.ReadOnly = !_hasPayload;

            _btnBrowse = new ModernButton();
            _btnBrowse.Text = "浏览...";
            _btnBrowse.Size = new Size(76, 26);
            _btnBrowse.Location = new Point(innerW - 92, 35);
            _btnBrowse.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _btnBrowse.Enabled = _hasPayload;
            _btnBrowse.Click += OnBrowseClick;

            _chkDesktop = new CheckBox();
            _chkDesktop.Text = "创建桌面快捷方式（Codex (Prism)）";
            _chkDesktop.ForeColor = TextMain;
            _chkDesktop.BackColor = BgCard;
            _chkDesktop.Location = new Point(16, 72);
            _chkDesktop.AutoSize = true;
            _chkDesktop.Checked = true;
            _chkDesktop.Visible = _hasPayload;

            _chkPurge = new CheckBox();
            _chkPurge.Text = "卸载时同时清理配置与壁纸";
            _chkPurge.ForeColor = TextMuted;
            _chkPurge.BackColor = BgCard;
            _chkPurge.Location = new Point(_hasPayload ? 290 : 16, 72);
            _chkPurge.AutoSize = true;
            _chkPurge.Checked = false;

            pathCard.Controls.Add(lblDir);
            pathCard.Controls.Add(_txtPath);
            pathCard.Controls.Add(_btnBrowse);
            pathCard.Controls.Add(_chkDesktop);
            pathCard.Controls.Add(_chkPurge);
            Controls.Add(pathCard);

            // Primary Action Row
            int btnY1 = 328;
            int colW = (innerW - 12) / 2;

            _btnPrimary = new ModernButton();
            _btnPrimary.Text = _hasPayload ? "一键安装 / 更新 Prism" : "重新注册入口并启动后台";
            _btnPrimary.Location = new Point(pad, btnY1);
            _btnPrimary.Size = new Size(colW, 40);
            _btnPrimary.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
            _btnPrimary.FillNormal = AccentBlue;
            _btnPrimary.FillHover = AccentHover;
            _btnPrimary.BorderColor = Color.FromArgb(92, 166, 255);
            _btnPrimary.ForeColor = Color.White;
            _btnPrimary.Click += OnInstallOrRepairClick;
            Controls.Add(_btnPrimary);

            _btnLaunch = new ModernButton();
            _btnLaunch.Text = "启动 Codex (Prism)";
            _btnLaunch.Location = new Point(pad + colW + 12, btnY1);
            _btnLaunch.Size = new Size(colW, 40);
            _btnLaunch.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
            _btnLaunch.FillNormal = Color.FromArgb(24, 72, 66);
            _btnLaunch.FillHover = Color.FromArgb(30, 92, 84);
            _btnLaunch.BorderColor = Color.FromArgb(45, 148, 128);
            _btnLaunch.ForeColor = Color.FromArgb(224, 255, 248);
            _btnLaunch.Click += OnLaunchClick;
            Controls.Add(_btnLaunch);

            // Secondary Action Row
            int btnY2 = 378;
            int subW = (innerW - 24) / 4;

            _btnRefresh = new ModernButton();
            _btnRefresh.Text = "状态诊断";
            _btnRefresh.Location = new Point(pad, btnY2);
            _btnRefresh.Size = new Size(subW, 32);
            _btnRefresh.Click += delegate { RefreshStatusAsync(true); };
            Controls.Add(_btnRefresh);

            _btnStop = new ModernButton();
            _btnStop.Text = "停止后台";
            _btnStop.Location = new Point(pad + (subW + 8), btnY2);
            _btnStop.Size = new Size(subW, 32);
            _btnStop.Click += OnStopClick;
            Controls.Add(_btnStop);

            _btnOpenDir = new ModernButton();
            _btnOpenDir.Text = "打开目录";
            _btnOpenDir.Location = new Point(pad + (subW + 8) * 2, btnY2);
            _btnOpenDir.Size = new Size(subW, 32);
            _btnOpenDir.Click += OnOpenDirClick;
            Controls.Add(_btnOpenDir);

            _btnUninstall = new ModernButton();
            _btnUninstall.Text = "卸载 Prism";
            _btnUninstall.Location = new Point(pad + (subW + 8) * 3, btnY2);
            _btnUninstall.Size = new Size(innerW - (subW + 8) * 3, 32);
            _btnUninstall.FillNormal = Color.FromArgb(62, 24, 34);
            _btnUninstall.FillHover = Color.FromArgb(84, 32, 46);
            _btnUninstall.BorderColor = Color.FromArgb(132, 52, 72);
            _btnUninstall.ForeColor = Color.FromArgb(255, 214, 222);
            _btnUninstall.Click += OnUninstallClick;
            Controls.Add(_btnUninstall);

            // Progress Bar
            _progress = new ProgressBar();
            _progress.Location = new Point(pad, 422);
            _progress.Size = new Size(innerW, 6);
            _progress.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            _progress.Style = ProgressBarStyle.Continuous;
            _progress.Minimum = 0;
            _progress.Maximum = 100;
            Controls.Add(_progress);

            // Log Box
            _txtLog = new TextBox();
            _txtLog.Location = new Point(pad, 438);
            _txtLog.Size = new Size(innerW, ClientSize.Height - 456);
            _txtLog.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
            _txtLog.Multiline = true;
            _txtLog.ReadOnly = true;
            _txtLog.ScrollBars = ScrollBars.Vertical;
            _txtLog.BackColor = Color.FromArgb(10, 13, 20);
            _txtLog.ForeColor = Color.FromArgb(182, 196, 218);
            _txtLog.BorderStyle = BorderStyle.FixedSingle;
            _txtLog.Font = new Font("Consolas", 8.5f);
            Controls.Add(_txtLog);
        }

        private Label AddStatusRow(Control parent, string title, string initialVal, int x, int y, int width)
        {
            Label k = new Label();
            k.Text = title;
            k.ForeColor = TextMuted;
            k.Font = new Font("Microsoft YaHei UI", 8.2f);
            k.Location = new Point(x, y);
            k.AutoSize = true;

            Label v = new Label();
            v.Text = initialVal;
            v.ForeColor = TextMain;
            v.Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold);
            v.Location = new Point(x, y + 18);
            v.Size = new Size(width, 22);
            v.AutoEllipsis = true;

            parent.Controls.Add(k);
            parent.Controls.Add(v);
            return v;
        }

        private string DetectDefaultInstallDir()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            if (!_hasPayload && File.Exists(Path.Combine(baseDir, "bin", "codex-prism.mjs")))
            {
                return baseDir;
            }
            try
            {
                string ps1 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism", "LaunchCodexPrism.ps1");
                if (File.Exists(ps1))
                {
                    string txt = File.ReadAllText(ps1, Encoding.UTF8);
                    Match m = Regex.Match(txt, @"\$cliPath\s*=\s*'([^']+)'");
                    if (m.Success)
                    {
                        string cli = m.Groups[1].Value;
                        string binDir = Path.GetDirectoryName(cli);
                        string root = binDir != null ? Path.GetDirectoryName(binDir) : null;
                        if (!string.IsNullOrEmpty(root) && Directory.Exists(root))
                        {
                            return root;
                        }
                    }
                }
            }
            catch { }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CodexPrism");
        }

        private void AppendLog(string line)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(AppendLog), line);
                return;
            }
            string ts = DateTime.Now.ToString("HH:mm:ss");
            _txtLog.AppendText("[" + ts + "] " + line + Environment.NewLine);
        }

        private void SetBusy(bool busy, int progress = 0)
        {
            _busy = busy;
            Action apply = delegate
            {
                _btnPrimary.Enabled = !busy;
                _btnLaunch.Enabled = !busy;
                _btnRefresh.Enabled = !busy;
                _btnStop.Enabled = !busy;
                _btnUninstall.Enabled = !busy;
                _btnBrowse.Enabled = !busy && _hasPayload;
                _progress.Value = Math.Max(0, Math.Min(100, progress));
            };
            if (InvokeRequired) BeginInvoke(apply);
            else apply();
        }

        private void FinishAction(int progress, bool refreshStatus, bool logDetails = false)
        {
            _busy = false;
            Action finish = delegate
            {
                _btnPrimary.Enabled = true;
                _btnLaunch.Enabled = true;
                _btnRefresh.Enabled = true;
                _btnStop.Enabled = true;
                _btnUninstall.Enabled = true;
                _btnBrowse.Enabled = _hasPayload;
                _progress.Value = Math.Max(0, Math.Min(100, progress));
                if (refreshStatus) RefreshStatusAsync(logDetails);
            };
            if (InvokeRequired) BeginInvoke(finish);
            else finish();
        }

        private void OnBrowseClick(object sender, EventArgs e)
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择 Codex Prism 安装目录";
                if (Directory.Exists(_txtPath.Text)) dlg.SelectedPath = _txtPath.Text;
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(dlg.SelectedPath))
                {
                    _txtPath.Text = dlg.SelectedPath;
                    RefreshStatusAsync();
                }
            }
        }

        private void OnOpenDirClick(object sender, EventArgs e)
        {
            string dir = _txtPath.Text.Trim();
            if (!Directory.Exists(dir))
            {
                dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism");
            }
            if (Directory.Exists(dir))
            {
                Process.Start("explorer.exe", "\"" + dir + "\"");
            }
            else
            {
                AppendLog("目录尚未创建: " + _txtPath.Text.Trim());
            }
        }

        private static string FindSystemNode(out string versionText, out int major)
        {
            versionText = "";
            major = 0;
            try
            {
                ProcessResult whereRes = RunProcess("where.exe", "node.exe", null, 5000);
                if (whereRes.ExitCode == 0 && !string.IsNullOrEmpty(whereRes.StdOut))
                {
                    string[] lines = whereRes.StdOut.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                    for (int i = 0; i < lines.Length; i++)
                    {
                        string cand = lines[i].Trim();
                        if (!File.Exists(cand)) continue;
                        ProcessResult verRes = RunProcess(cand, "-v", null, 5000);
                        if (verRes.ExitCode == 0)
                        {
                            string v = verRes.StdOut.Trim();
                            Match m = Regex.Match(v, @"v(\d+)\.");
                            int mj = m.Success ? int.Parse(m.Groups[1].Value) : 0;
                            if (mj >= 22)
                            {
                                versionText = v;
                                major = mj;
                                return cand;
                            }
                            if (string.IsNullOrEmpty(versionText))
                            {
                                versionText = v;
                                major = mj;
                            }
                        }
                    }
                }
            }
            catch { }
            return null;
        }

        private string ResolveInstalledNode(string installDir, out string label, out bool ok)
        {
            string bundled = Path.Combine(installDir, "runtime", "node.exe");
            if (File.Exists(bundled))
            {
                ProcessResult v = RunProcess(bundled, "-v", null, 5000);
                string ver = v.ExitCode == 0 ? v.StdOut.Trim() : "builtin";
                label = "内置 " + ver;
                ok = true;
                return bundled;
            }
            string sysVer;
            int major;
            string sysNode = FindSystemNode(out sysVer, out major);
            if (!string.IsNullOrEmpty(sysNode))
            {
                label = "系统 " + sysVer;
                ok = true;
                return sysNode;
            }
            if (_hasBundledNode)
            {
                label = "安装包内置 Node.js（免装环境）";
                ok = true;
                return null;
            }
            label = string.IsNullOrEmpty(sysVer) ? "未安装 Node.js >= 22" : ("版本过低 (" + sysVer + "，需 >= 22)");
            ok = false;
            return null;
        }

        private void RefreshStatusAsync(bool logDetails = false)
        {
            if (_busy) return;
            string dir = _txtPath.Text.Trim();
            Task.Run(delegate
            {
                string nodeLabel;
                bool nodeOk;
                string nodeExe = ResolveInstalledNode(dir, out nodeLabel, out nodeOk);
                string cliPath = Path.Combine(dir, "bin", "codex-prism.mjs");

                string codexText = "未检测到 OpenAI.Codex";
                Color codexColor = AccentAmber;
                string daemonText = "未运行";
                Color daemonColor = TextMuted;
                string taskText = "未注册";
                Color taskColor = TextMuted;

                if (!string.IsNullOrEmpty(nodeExe) && File.Exists(cliPath))
                {
                    ProcessResult doc = RunProcess(nodeExe, "\"" + cliPath + "\" doctor", dir, 12000);
                    if (!string.IsNullOrEmpty(doc.StdOut))
                    {
                        try
                        {
                            JavaScriptSerializer js = new JavaScriptSerializer();
                            Dictionary<string, object> obj = js.Deserialize<Dictionary<string, object>>(doc.StdOut);
                            if (obj != null)
                            {
                                Dictionary<string, object> pkg = GetDict(obj, "package");
                                if (pkg != null && GetBool(pkg, "ok"))
                                {
                                    codexText = "已安装 v" + GetStr(pkg, "version");
                                    codexColor = AccentGreen;
                                }

                                bool alive = GetBool(obj, "daemonAlive");
                                int pid = GetInt(obj, "daemonPid");
                                Dictionary<string, object> st = GetDict(obj, "state");
                                string stName = st != null ? GetStr(st, "status") : "";
                                int attached = st != null ? GetInt(st, "attachedWindows") : 0;

                                if (alive)
                                {
                                    if (attached > 0)
                                    {
                                        daemonText = "已附着 (" + attached + " 窗口 · PID " + pid + ")";
                                        daemonColor = AccentGreen;
                                    }
                                    else if (stName == "bare-codex-running")
                                    {
                                        daemonText = "运行中 · 当前为裸启官方 Codex";
                                        daemonColor = AccentAmber;
                                    }
                                    else
                                    {
                                        daemonText = "运行中 · 等待启动 Codex (PID " + pid + ")";
                                        daemonColor = Color.FromArgb(125, 200, 255);
                                    }
                                }
                                else
                                {
                                    daemonText = "未运行";
                                    daemonColor = TextMuted;
                                }

                                Dictionary<string, object> tsk = GetDict(obj, "scheduledTask");
                                if (tsk != null && GetBool(tsk, "autostartEnabled"))
                                {
                                    taskText = "已启用 (" + TASK_NAME + ")";
                                    taskColor = AccentGreen;
                                }
                            }
                            if (logDetails)
                            {
                                AppendLog("诊断完成: Codex=" + codexText + " | 后台=" + daemonText + " | 自启=" + taskText);
                            }
                        }
                        catch (Exception ex)
                        {
                            if (logDetails) AppendLog("诊断解析失败: " + ex.Message);
                        }
                    }
                }
                else
                {
                    // Lightweight native checks when Prism is not yet installed in the selected folder
                    ProcessResult pkgCheck = RunPowerShell("(Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue | Select-Object -First 1).Version", 8000);
                    string ver = pkgCheck.StdOut.Trim();
                    if (!string.IsNullOrEmpty(ver))
                    {
                        codexText = "已安装 v" + ver;
                        codexColor = AccentGreen;
                    }
                    int livePid = ReadLiveDaemonPid();
                    if (livePid > 0)
                    {
                        daemonText = "运行中 (PID " + livePid + ")";
                        daemonColor = Color.FromArgb(125, 200, 255);
                    }
                    ProcessResult taskCheck = RunPowerShell("$t = Get-ScheduledTask -TaskName '" + TASK_NAME + "' -ErrorAction SilentlyContinue; $r = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '" + TASK_NAME + "' -ErrorAction SilentlyContinue; if ($t -or $r) { '1' } else { '0' }", 6000);
                    if (taskCheck.StdOut.Trim() == "1")
                    {
                        taskText = "已启用 (" + TASK_NAME + ")";
                        taskColor = AccentGreen;
                    }
                    if (logDetails)
                    {
                        AppendLog("当前目录尚未安装 Prism（Codex=" + codexText + " | 后台=" + daemonText + " | 自启=" + taskText + "）。");
                    }
                }

                BeginInvoke(new Action(delegate
                {
                    _lblCodexVal.Text = codexText;
                    _lblCodexVal.ForeColor = codexColor;
                    _lblNodeVal.Text = nodeLabel;
                    _lblNodeVal.ForeColor = nodeOk ? AccentGreen : AccentRed;
                    _lblDaemonVal.Text = daemonText;
                    _lblDaemonVal.ForeColor = daemonColor;
                    _lblTaskVal.Text = taskText;
                    _lblTaskVal.ForeColor = taskColor;
                }));
            });
        }

        private void OnInstallOrRepairClick(object sender, EventArgs e)
        {
            if (_busy) return;
            string targetDir = _txtPath.Text.Trim();
            if (string.IsNullOrEmpty(targetDir))
            {
                MessageBox.Show(this, "请先选择有效的安装目录。", "Codex Prism", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            bool createDesktop = _chkDesktop.Checked;
            SetBusy(true, 10);

            Task.Run(delegate
            {
                try
                {
                    if (!_hasBundledNode)
                    {
                        string sysVer;
                        int mj;
                        string checkSys = FindSystemNode(out sysVer, out mj);
                        string existingBundled = Path.Combine(targetDir, "runtime", "node.exe");
                        if (string.IsNullOrEmpty(checkSys) && !File.Exists(existingBundled))
                        {
                            AppendLog("错误: 轻量版需要系统安装 Node.js >= 22（当前: " + (string.IsNullOrEmpty(sysVer) ? "未安装" : sysVer) + "）。");
                            BeginInvoke(new Action(delegate
                            {
                                DialogResult dr = MessageBox.Show(
                                    this,
                                    "未检测到 Node.js >= 22。\n\n你可以选择「独立版 (含 Node.js)」，或点击「确定」前往 nodejs.org 下载安装 Node.js 22+。",
                                    "缺少 Node.js >= 22",
                                    MessageBoxButtons.OKCancel,
                                    MessageBoxIcon.Warning
                                );
                                if (dr == DialogResult.OK)
                                {
                                    try { Process.Start("https://nodejs.org/"); } catch { }
                                }
                            }));
                            SetBusy(false, 0);
                            return;
                        }
                    }

                    // 1. Stop existing daemon cleanly before extracting
                    string oldCli = Path.Combine(targetDir, "bin", "codex-prism.mjs");
                    string dummyLbl;
                    bool dummyOk;
                    string oldNode = ResolveInstalledNode(targetDir, out dummyLbl, out dummyOk);
                    if (!string.IsNullOrEmpty(oldNode) && File.Exists(oldCli))
                    {
                        AppendLog("正在停止旧版守护进程...");
                        RunProcess(oldNode, "\"" + oldCli + "\" stop", targetDir, 15000);
                        Thread.Sleep(400);
                    }
                    else
                    {
                        string stopFlag = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism", "stop.flag");
                        try
                        {
                            string flagDir = Path.GetDirectoryName(stopFlag);
                            if (Directory.Exists(flagDir))
                            {
                                File.WriteAllText(stopFlag, DateTime.UtcNow.Ticks.ToString());
                                Thread.Sleep(1200);
                            }
                        }
                        catch { }
                    }
                    SetBusy(true, 30);

                    // 2. Extract embedded payload if in Setup mode
                    if (_hasPayload)
                    {
                        AppendLog("正在解压 Codex Prism 到: " + targetDir);
                        Directory.CreateDirectory(targetDir);
                        ExtractPayload(targetDir);
                        AppendLog("文件解压完成。");
                    }
                    SetBusy(true, 65);

                    // 3. Run `node bin/codex-prism.mjs install`
                    string activeNode = ResolveInstalledNode(targetDir, out dummyLbl, out dummyOk);
                    string cliPath = Path.Combine(targetDir, "bin", "codex-prism.mjs");
                    if (string.IsNullOrEmpty(activeNode) || !File.Exists(cliPath))
                    {
                        throw new InvalidOperationException("找不到可用的 node.exe 或 bin/codex-prism.mjs。");
                    }

                    AppendLog("正在注册快捷方式、自启守护进程与配置...");
                    ProcessResult inst = RunProcess(activeNode, "\"" + cliPath + "\" install", targetDir, 25000);
                    if (inst.ExitCode != 0)
                    {
                        throw new InvalidOperationException("install 返回非零状态 (" + inst.ExitCode + "): " + (inst.StdErr + " " + inst.StdOut).Trim());
                    }
                    SetBusy(true, 85);

                    // 4. Start scheduled task so daemon persists outside this process
                    RunPowerShell("Start-ScheduledTask -TaskName '" + TASK_NAME + "' -ErrorAction SilentlyContinue", 8000);

                    // 5. Create Manager Start Menu shortcut + optional Desktop shortcut
                    string mgrExe = Path.Combine(targetDir, "CodexPrism.exe");
                    if (File.Exists(mgrExe))
                    {
                        string startPrograms = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Start Menu", "Programs");
                        CreateShortcut(Path.Combine(startPrograms, START_MENU_MGR), mgrExe, "", targetDir, "Codex Prism 桌面管理面板", mgrExe);
                    }
                    if (createDesktop)
                    {
                        string vbs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism", "LaunchCodexPrism.vbs");
                        string wscript = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "wscript.exe");
                        string desktopLnk = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), DESKTOP_SHORTCUT);
                        string iconPath = File.Exists(mgrExe) ? mgrExe : "";
                        CreateShortcut(desktopLnk, wscript, "//B //NoLogo \"" + vbs + "\"", targetDir, "OpenAI Codex (Prism)", iconPath);
                        AppendLog("已创建桌面快捷方式: " + DESKTOP_SHORTCUT);
                    }

                    AppendLog("安装/更新完成！如果 Codex 当前正在运行，请先从托盘彻底退出再点「启动 Codex (Prism)」。");
                    FinishAction(100, true, true);
                }
                catch (Exception ex)
                {
                    AppendLog("安装失败: " + ex.Message);
                    FinishAction(0, false);
                    BeginInvoke(new Action(delegate
                    {
                        MessageBox.Show(this, "安装失败:\n" + ex.Message, "Codex Prism", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            });
        }

        private void ExtractPayload(string targetDir)
        {
            string fullRoot = Path.GetFullPath(targetDir).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(PAYLOAD_RES))
            using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                int total = Math.Max(1, zip.Entries.Count);
                int idx = 0;
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    idx++;
                    string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    if (string.IsNullOrEmpty(rel)) continue;
                    string destPath = Path.GetFullPath(Path.Combine(targetDir, rel));
                    if (!destPath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) continue;
                    if (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\"))
                    {
                        Directory.CreateDirectory(destPath);
                        continue;
                    }
                    string parent = Path.GetDirectoryName(destPath);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    // Avoid overwriting currently executing manager exe if same path
                    if (string.Equals(destPath, Path.GetFullPath(Application.ExecutablePath), StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    using (Stream entryStream = entry.Open())
                    using (FileStream fs = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        entryStream.CopyTo(fs);
                    }
                    if (idx % 10 == 0 || idx == total)
                    {
                        int pct = 30 + (int)(idx * 32.0 / total);
                        SetBusy(true, pct);
                    }
                }
            }
        }

        private void OnLaunchClick(object sender, EventArgs e)
        {
            if (_busy) return;
            string dir = _txtPath.Text.Trim();
            string dummyLbl;
            bool dummyOk;
            string nodeExe = ResolveInstalledNode(dir, out dummyLbl, out dummyOk);
            string cliPath = Path.Combine(dir, "bin", "codex-prism.mjs");
            if (string.IsNullOrEmpty(nodeExe) || !File.Exists(cliPath))
            {
                MessageBox.Show(this, "请先点击「一键安装 / 更新 Prism」。", "Codex Prism", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            SetBusy(true, 40);
            Task.Run(delegate
            {
                try
                {
                    AppendLog("正在启动 Codex (Prism) 并确保守护进程运行...");
                    ProcessResult res = RunProcess(nodeExe, "\"" + cliPath + "\" launch", dir, 20000);
                    RunPowerShell("Start-ScheduledTask -TaskName '" + TASK_NAME + "' -ErrorAction SilentlyContinue", 6000);
                    if (res.ExitCode == 0)
                    {
                        AppendLog("已触发启动，进入窗口后按 Alt + Shift + P 打开 Prism Dock。");
                    }
                    else
                    {
                        AppendLog("启动返回异常: " + (res.StdErr + " " + res.StdOut).Trim());
                    }
                }
                catch (Exception ex)
                {
                    AppendLog("启动失败: " + ex.Message);
                }
                finally
                {
                    FinishAction(100, true);
                }
            });
        }

        private void OnStopClick(object sender, EventArgs e)
        {
            if (_busy) return;
            string dir = _txtPath.Text.Trim();
            SetBusy(true, 30);
            Task.Run(delegate
            {
                try
                {
                    string dummyLbl;
                    bool dummyOk;
                    string nodeExe = ResolveInstalledNode(dir, out dummyLbl, out dummyOk);
                    string cliPath = Path.Combine(dir, "bin", "codex-prism.mjs");
                    if (!string.IsNullOrEmpty(nodeExe) && File.Exists(cliPath))
                    {
                        AppendLog("正在停止 Prism 守护进程...");
                        ProcessResult stopRes = RunProcess(nodeExe, "\"" + cliPath + "\" stop", dir, 15000);
                        if (stopRes.ExitCode != 0)
                        {
                            AppendLog("CLI 停止返回异常，尝试本机安全终止...");
                            StopDaemonFallback();
                        }
                        AppendLog("守护进程已停止，Codex 窗口样式已恢复。");
                    }
                    else
                    {
                        StopDaemonFallback();
                        AppendLog("已完成后台守护进程停止检查。");
                    }
                }
                catch (Exception ex)
                {
                    AppendLog("停止失败: " + ex.Message);
                }
                finally
                {
                    FinishAction(0, true);
                }
            });
        }

        private void OnUninstallClick(object sender, EventArgs e)
        {
            if (_busy) return;
            bool purge = _chkPurge.Checked;
            string dir = _txtPath.Text.Trim();
            bool isGitRepo = !string.IsNullOrEmpty(dir) && Directory.Exists(Path.Combine(dir, ".git"));
            string msg = purge
                ? "确认彻底卸载 Codex Prism 并删除所有本地配置、壁纸" + (isGitRepo ? "？（检测到 .git 开发仓库，将保留源码目录）" : "与已安装程序文件？")
                : "确认卸载 Codex Prism 的守护进程、自启任务、快捷方式" + (isGitRepo ? "？（保留壁纸配置与 .git 源码目录）" : "与已安装程序文件？（保留个人壁纸与配置）");
            if (MessageBox.Show(this, msg, "卸载确认", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
            {
                return;
            }
            SetBusy(true, 20);
            Task.Run(delegate
            {
                List<string> summary = new List<string>();
                bool needSelfDelete = false;
                try
                {
                    string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism");
                    // Also discover real active install dir from LaunchCodexPrism.ps1 in case user selected another path
                    string activeInstallDir = DetectRegisteredInstallDir();
                    string effectiveDir = !string.IsNullOrEmpty(dir) ? dir : activeInstallDir;

                    // 1. Try official CLI uninstall first (handles live CDP dispose in open Codex windows)
                    string dummyLbl;
                    bool dummyOk;
                    string cliDir = File.Exists(Path.Combine(effectiveDir ?? "", "bin", "codex-prism.mjs"))
                        ? effectiveDir
                        : activeInstallDir;
                    string nodeExe = !string.IsNullOrEmpty(cliDir) ? ResolveInstalledNode(cliDir, out dummyLbl, out dummyOk) : null;
                    string cliPath = !string.IsNullOrEmpty(cliDir) ? Path.Combine(cliDir, "bin", "codex-prism.mjs") : null;
                    if (!string.IsNullOrEmpty(nodeExe) && !string.IsNullOrEmpty(cliPath) && File.Exists(cliPath))
                    {
                        AppendLog("正在通过 Prism CLI 卸载后台与界面注入...");
                        ProcessResult uninst = RunProcess(nodeExe, "\"" + cliPath + "\" uninstall" + (purge ? " --purge" : ""), cliDir, 20000);
                        if (uninst.ExitCode == 0)
                        {
                            summary.Add("已执行 Prism CLI 卸载");
                        }
                        else
                        {
                            AppendLog("CLI 卸载返回码 " + uninst.ExitCode + "，继续执行本机兜底清理...");
                        }
                    }
                    SetBusy(true, 45);

                    // 2. Native fallback: guarantee daemon is stopped so runtime/node.exe is unlocked
                    if (StopDaemonFallback())
                    {
                        summary.Add("已停止后台守护进程");
                    }

                    // 3. Native fallback: remove Scheduled Task + HKCU Run
                    RunProcess("schtasks.exe", "/Delete /TN " + TASK_NAME + " /F", null, 8000);
                    RunPowerShell(
                        "$t = Get-ScheduledTask -TaskName '" + TASK_NAME + "' -ErrorAction SilentlyContinue; " +
                        "if ($t) { Unregister-ScheduledTask -TaskName '" + TASK_NAME + "' -Confirm:$false -ErrorAction SilentlyContinue }; " +
                        "if (Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '" + TASK_NAME + "' -ErrorAction SilentlyContinue) { " +
                        "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '" + TASK_NAME + "' -ErrorAction SilentlyContinue }",
                        10000
                    );
                    summary.Add("已移除开机自启任务");
                    SetBusy(true, 65);

                    // 4. Remove all Start Menu & Desktop shortcuts
                    string startPrograms = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Start Menu", "Programs");
                    if (SafeDeleteFile(Path.Combine(startPrograms, DESKTOP_SHORTCUT))) summary.Add("已删除开始菜单 Codex (Prism)");
                    if (SafeDeleteFile(Path.Combine(startPrograms, START_MENU_MGR))) summary.Add("已删除开始菜单管理入口");
                    if (SafeDeleteFile(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), DESKTOP_SHORTCUT))) summary.Add("已删除桌面快捷方式");

                    // 5. Clean ~/.codex-prism runtime files (or full purge)
                    if (Directory.Exists(dataDir))
                    {
                        if (purge)
                        {
                            SafeDeleteDir(dataDir);
                            summary.Add("已彻底清理 .codex-prism 配置与壁纸");
                        }
                        else
                        {
                            string[] runtimeFiles = new[]
                            {
                                "LaunchCodexPrism.ps1", "LaunchCodexPrism.vbs", "StartDaemonSilent.vbs",
                                "LaunchOfficialCodex.cmd", "state.json", "daemon.pid", "stop.flag",
                                "daemon.log", "ui-update.json", "heatmap-cache.json", "CodexPrism.ico"
                            };
                            for (int i = 0; i < runtimeFiles.Length; i++)
                            {
                                SafeDeleteFile(Path.Combine(dataDir, runtimeFiles[i]));
                            }
                            summary.Add("已清理运行时脚本（保留壁纸与配置）");
                        }
                    }
                    SetBusy(true, 82);

                    // 6. Clean installed program directory (only managed Prism payload files; never delete a .git repo)
                    List<string> dirsToClean = new List<string>();
                    if (!string.IsNullOrEmpty(effectiveDir) && Directory.Exists(effectiveDir)) dirsToClean.Add(Path.GetFullPath(effectiveDir));
                    if (!string.IsNullOrEmpty(activeInstallDir) && Directory.Exists(activeInstallDir))
                    {
                        string fullActive = Path.GetFullPath(activeInstallDir);
                        if (!dirsToClean.Exists(delegate (string x) { return string.Equals(x, fullActive, StringComparison.OrdinalIgnoreCase); }))
                        {
                            dirsToClean.Add(fullActive);
                        }
                    }
                    for (int d = 0; d < dirsToClean.Count; d++)
                    {
                        string cleanTarget = dirsToClean[d];
                        bool selfDeferred;
                        if (CleanInstalledDirectory(cleanTarget, out selfDeferred))
                        {
                            summary.Add("已清理安装目录: " + cleanTarget);
                            if (selfDeferred)
                            {
                                needSelfDelete = true;
                                _pendingSelfDeleteDir = cleanTarget;
                            }
                        }
                    }

                    AppendLog("卸载完成: " + string.Join("；", summary.ToArray()));
                    FinishAction(100, true, true);

                    BeginInvoke(new Action(delegate
                    {
                        string doneMsg = needSelfDelete
                            ? "Codex Prism 已卸载完成。\n\n点击「确定」将关闭当前管理窗口并自动清理剩余的管理程序文件。"
                            : "Codex Prism 已卸载完成。\n\n" + string.Join("\n", summary.ToArray());
                        MessageBox.Show(this, doneMsg, "卸载完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
                        if (needSelfDelete) Close();
                    }));
                }
                catch (Exception ex)
                {
                    AppendLog("卸载出错: " + ex.Message);
                    FinishAction(0, true);
                    BeginInvoke(new Action(delegate
                    {
                        MessageBox.Show(this, "卸载过程出错:\n" + ex.Message, "Codex Prism", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            });
        }

        private static string DetectRegisteredInstallDir()
        {
            try
            {
                string ps1 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism", "LaunchCodexPrism.ps1");
                if (!File.Exists(ps1)) return null;
                string txt = File.ReadAllText(ps1, Encoding.UTF8);
                Match m = Regex.Match(txt, @"\$cliPath\s*=\s*'([^']+)'");
                if (!m.Success) return null;
                string binDir = Path.GetDirectoryName(m.Groups[1].Value);
                return binDir != null ? Path.GetDirectoryName(binDir) : null;
            }
            catch { return null; }
        }

        private static int ReadLiveDaemonPid()
        {
            try
            {
                string pidFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism", "daemon.pid");
                if (!File.Exists(pidFile)) return 0;
                int pid;
                if (!int.TryParse(File.ReadAllText(pidFile, Encoding.UTF8).Trim(), out pid) || pid <= 0) return 0;
                using (Process p = Process.GetProcessById(pid))
                {
                    if (!p.HasExited) return pid;
                }
            }
            catch { }
            return 0;
        }

        private static bool StopDaemonFallback()
        {
            string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex-prism");
            int pid = ReadLiveDaemonPid();
            if (pid <= 0) return false;
            try
            {
                if (Directory.Exists(dataDir))
                {
                    File.WriteAllText(Path.Combine(dataDir, "stop.flag"), DateTime.UtcNow.Ticks.ToString());
                }
            }
            catch { }
            for (int i = 0; i < 25; i++)
            {
                if (ReadLiveDaemonPid() <= 0) return true;
                Thread.Sleep(200);
            }
            // Verify the process is actually our Codex Prism node daemon before killing
            try
            {
                RunPowerShell(
                    "$p = Get-CimInstance Win32_Process -Filter \"ProcessId=" + pid + "\" -ErrorAction SilentlyContinue; " +
                    "if ($p -and $p.CommandLine -like '*codex-prism.mjs*') { Stop-Process -Id " + pid + " -Force -ErrorAction SilentlyContinue }",
                    6000
                );
                Thread.Sleep(400);
            }
            catch { }
            return ReadLiveDaemonPid() <= 0;
        }

        private bool CleanInstalledDirectory(string dir, out bool selfDeferred)
        {
            selfDeferred = false;
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
            if (Directory.Exists(Path.Combine(dir, ".git")))
            {
                AppendLog("检测到开发仓库 (.git)，保留源码目录: " + dir);
                return false;
            }
            // Only clean directories that look like an installed Codex Prism payload
            if (!File.Exists(Path.Combine(dir, "bin", "codex-prism.mjs")) &&
                !File.Exists(Path.Combine(dir, "CodexPrism.exe")))
            {
                return false;
            }
            string[] managedDirs = new[] { "bin", "src", "assets", "runtime" };
            for (int i = 0; i < managedDirs.Length; i++)
            {
                SafeDeleteDir(Path.Combine(dir, managedDirs[i]));
            }
            string[] managedFiles = new[]
            {
                "package.json", "config.example.json", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md",
                "README.md", "README.zh-CN.md", "CHANGELOG.md", "UPDATES.md", "native-themes.html"
            };
            for (int i = 0; i < managedFiles.Length; i++)
            {
                SafeDeleteFile(Path.Combine(dir, managedFiles[i]));
            }
            string mgrExe = Path.Combine(dir, "CodexPrism.exe");
            if (File.Exists(mgrExe))
            {
                string selfExe = Path.GetFullPath(Application.ExecutablePath);
                if (string.Equals(Path.GetFullPath(mgrExe), selfExe, StringComparison.OrdinalIgnoreCase))
                {
                    selfDeferred = true;
                }
                else
                {
                    SafeDeleteFile(mgrExe);
                }
            }
            if (!selfDeferred)
            {
                try
                {
                    if (Directory.GetFileSystemEntries(dir).Length == 0)
                    {
                        Directory.Delete(dir, false);
                    }
                }
                catch { }
            }
            return true;
        }

        private static bool SafeDeleteFile(string path)
        {
            try
            {
                if (File.Exists(path))
                {
                    File.Delete(path);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static void SafeDeleteDir(string path)
        {
            try
            {
                if (Directory.Exists(path)) Directory.Delete(path, true);
            }
            catch { }
        }

        private static void CreateShortcut(string lnkPath, string targetPath, string args, string workDir, string desc, string iconLoc)
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("$ws = New-Object -ComObject WScript.Shell");
            sb.AppendLine("$sc = $ws.CreateShortcut('" + EscapePs(lnkPath) + "')");
            sb.AppendLine("$sc.TargetPath = '" + EscapePs(targetPath) + "'");
            if (!string.IsNullOrEmpty(args)) sb.AppendLine("$sc.Arguments = '" + EscapePs(args) + "'");
            if (!string.IsNullOrEmpty(workDir)) sb.AppendLine("$sc.WorkingDirectory = '" + EscapePs(workDir) + "'");
            if (!string.IsNullOrEmpty(desc)) sb.AppendLine("$sc.Description = '" + EscapePs(desc) + "'");
            if (!string.IsNullOrEmpty(iconLoc)) sb.AppendLine("$sc.IconLocation = '" + EscapePs(iconLoc) + ",0'");
            sb.AppendLine("$sc.Save()");
            RunPowerShell(sb.ToString(), 10000);
        }

        private static string EscapePs(string s)
        {
            return (s ?? "").Replace("'", "''");
        }

        private static ProcessResult RunPowerShell(string script, int timeoutMs)
        {
            string psExe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe");
            string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
            return RunProcess(psExe, "-NoLogo -NoProfile -NonInteractive -EncodedCommand " + encoded, null, timeoutMs);
        }

        private static ProcessResult RunProcess(string fileName, string arguments, string workDir, int timeoutMs)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = arguments;
            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir)) psi.WorkingDirectory = workDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            using (Process p = new Process())
            {
                p.StartInfo = psi;
                StringBuilder stdout = new StringBuilder();
                StringBuilder stderr = new StringBuilder();
                p.OutputDataReceived += delegate (object s, DataReceivedEventArgs ev) { if (ev.Data != null) stdout.AppendLine(ev.Data); };
                p.ErrorDataReceived += delegate (object s, DataReceivedEventArgs ev) { if (ev.Data != null) stderr.AppendLine(ev.Data); };
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                if (!p.WaitForExit(timeoutMs))
                {
                    try { p.Kill(); } catch { }
                    return new ProcessResult { ExitCode = -1, StdOut = stdout.ToString(), StdErr = "Timed out" };
                }
                p.WaitForExit();
                return new ProcessResult { ExitCode = p.ExitCode, StdOut = stdout.ToString(), StdErr = stderr.ToString() };
            }
        }

        private static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v)) return v as Dictionary<string, object>;
            return null;
        }

        private static string GetStr(Dictionary<string, object> d, string key)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null) return Convert.ToString(v);
            return "";
        }

        private static bool GetBool(Dictionary<string, object> d, string key)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v is bool) return (bool)v;
            return false;
        }

        private static int GetInt(Dictionary<string, object> d, string key)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null)
            {
                try { return Convert.ToInt32(v); } catch { }
            }
            return 0;
        }

        private sealed class ProcessResult
        {
            public int ExitCode;
            public string StdOut;
            public string StdErr;
        }
    }
}
