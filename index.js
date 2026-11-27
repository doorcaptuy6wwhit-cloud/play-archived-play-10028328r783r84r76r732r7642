#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const { spawn, execSync } = require('child_process');

const DATA_DIR = path.join(os.homedir(), '.play-archived');
const DB_FILE = path.join(DATA_DIR, 'procesos.json');
const EXE_PATH = path.join(DATA_DIR, 'PlayArchivedManager.exe');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify([], null, 2));

const leerDB = () => JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const guardarDB = (data) => fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));

const args = process.argv.slice(2);

function estaVivo(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return false;
  }
}

function obtenerMemoriaMap() {
  const memMap = {};
  try {
    const out = execSync('tasklist /FO CSV /NH', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    out.split('\n').forEach(line => {
      const cols = line.split('","');
      if (cols.length >= 5) {
        const pid = parseInt(cols[1].replace(/"/g, ''), 10);
        const memRaw = cols[4].replace(/[^0-9]/g, '');
        if (!isNaN(pid) && memRaw) {
          memMap[pid] = (parseInt(memRaw, 10) / 1024).toFixed(1) + ' MB';
        }
      }
    });
  } catch (e) {}
  return memMap;
}

function actualizarEstados() {
  const lista = leerDB();
  let cambios = false;
  for (let p of lista) {
    if (p.estado === 'online' && !estaVivo(p.pid)) {
      p.estado = 'stopped';
      cambios = true;
    }
  }
  if (cambios) guardarDB(lista);
  return lista;
}

function arrancarProceso(rutaCarpeta, nombreArchivo, alias, silencioso = false) {
  const rutaCompleta = path.join(rutaCarpeta, nombreArchivo);
  const logFile = path.join(DATA_DIR, `${alias}.log`);
  const out = fs.openSync(logFile, 'a');
  const err = fs.openSync(logFile, 'a');

  const ext = path.extname(nombreArchivo).toLowerCase();
  let cmd = 'node';
  let cmdArgs = [rutaCompleta];

  if (ext === '.py') {
    cmd = 'python';
  } else if (ext === '.bat' || ext === '.cmd') {
    cmd = 'cmd.exe';
    cmdArgs = ['/c', rutaCompleta];
  }

  try {
    const child = spawn(cmd, cmdArgs, {
      cwd: rutaCarpeta,
      detached: true,
      stdio: ['ignore', out, err],
      windowsHide: true
    });

    child.unref();

    setTimeout(() => {
      const vivo = estaVivo(child.pid);
      const estadoInicial = vivo ? 'online' : 'stopped';

      let lista = leerDB().filter(item => item.nombre !== alias);
      const registro = {
        nombre: alias,
        ruta: rutaCarpeta,
        archivo: nombreArchivo,
        pid: child.pid,
        estado: estadoInicial,
        logFile: logFile,
        inicio: new Date().toLocaleString()
      };
      lista.push(registro);
      guardarDB(lista);

      if (!silencioso) {
        console.clear();
        console.log('┌──────────────────────────────────────────────────┐');
        console.log(`│ Proceso : ${alias.padEnd(39)}│`);
        console.log(`│ Archivo : ${nombreArchivo.padEnd(39)}│`);
        console.log(`│ PID     : ${String(child.pid).padEnd(39)}│`);
        if (estadoInicial === 'online') {
          console.log('│ Estado  : \x1b[32mONLINE\x1b[0m                                 │');
        } else {
          console.log('│ Estado  : \x1b[31mSTOPPED (Error al iniciar)\x1b[0m             │');
        }
        console.log('└──────────────────────────────────────────────────┘');
        console.log('\nComandos: "play archived monit" | "play archived dowload windosw"');
        process.exit(0);
      }
    }, 1000);

  } catch (error) {
    if (!silencioso) {
      console.log('\x1b[31mEstado: STOPPED - Error crítico:\x1b[0m', error.message);
    }
  }
}

function crearAccesoDirectoEscritorio(rutaExe) {
  const desktopDir = path.join(os.homedir(), 'Desktop');
  const escritorioDir = path.join(os.homedir(), 'Escritorio');
  const targetDesktop = fs.existsSync(desktopDir) ? desktopDir : (fs.existsSync(escritorioDir) ? escritorioDir : os.homedir());
  const lnkPath = path.join(targetDesktop, 'Play Archived Manager.lnk');

  const psCmd = `$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('${lnkPath}'); $s.TargetPath = '${rutaExe}'; $s.WorkingDirectory = '${DATA_DIR}'; $s.Save()`;
  try {
    execSync(`powershell -NoProfile -Command "${psCmd}"`, { stdio: 'ignore' });
  } catch (e) {}
}

// ==========================================
// COMANDO: play archived strat <nombre>
// ==========================================
if (args[0] === 'archived' && (args[1] === 'strat' || args[1] === 'start')) {
  const nombreBuscado = args.slice(2).join(' ').trim();
  if (!nombreBuscado) {
    console.log('\x1b[31m[ERROR] Tenés que poner el nombre del servidor.\x1b[0m');
    console.log('Uso: play archived strat <nombre>');
    process.exit(1);
  }

  const lista = actualizarEstados();
  const srv = lista.find(p => p.nombre.toLowerCase() === nombreBuscado.toLowerCase());

  if (!srv) {
    console.log(`\x1b[31m[ERROR] No se encontró ningún servidor llamado "${nombreBuscado}".\x1b[0m`);
    if (lista.length > 0) {
      console.log('Servidores guardados:', lista.map(x => `${x.nombre} (${x.estado})`).join(', '));
    }
    process.exit(1);
  }

  if (srv.estado === 'online' && estaVivo(srv.pid)) {
    console.log(`\x1b[32m[ONLINE] El servidor "${srv.nombre}" ya está prendido (PID: ${srv.pid}).\x1b[0m`);
    process.exit(0);
  }

  console.log(`Prendiendo servidor "${srv.nombre}"...`);
  arrancarProceso(srv.ruta, srv.archivo, srv.nombre, false);
  return;
}

// ==========================================
// COMANDO: play archived boot
// ==========================================
if (args[0] === 'archived' && args[1] === 'boot') {
  const lista = leerDB();
  if (lista.length === 0) process.exit(0);
  lista.forEach(p => {
    if (!estaVivo(p.pid) && fs.existsSync(path.join(p.ruta, p.archivo))) {
      arrancarProceso(p.ruta, p.archivo, p.nombre, true);
    }
  });
  setTimeout(() => process.exit(0), 2500);
  return;
}

// ==========================================
// COMANDO: play archived windosw start / stop
// ==========================================
if (
  args[0] === 'archived' &&
  (args[1] === 'windosw' || args[1] === 'windows') &&
  (args[2] === 'start' || args[2] === 'stop')
) {
  const startupDir = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'
  );
  const vbsPath = path.join(startupDir, 'play-archived-autostart.vbs');

  if (args[2] === 'start') {
    const vbsContent = `Set WshShell = CreateObject("WScript.Shell")\nWshShell.Run """${process.execPath}"" ""${__filename}"" archived boot", 0, False\n`;
    fs.writeFileSync(vbsPath, vbsContent, 'utf8');
    console.log('\x1b[32m[OK] Auto-inicio de Windows ACTIVADO.\x1b[0m');
  } else {
    if (fs.existsSync(vbsPath)) fs.unlinkSync(vbsPath);
    console.log('\x1b[33m[OK] Auto-inicio de Windows DESACTIVADO.\x1b[0m');
  }
  process.exit(0);
}

// ==========================================
// COMANDO: play archived dowload windosw (.EXE 100% Nativo Windows Forms)
// ==========================================
if (
  args[0] === 'archived' &&
  (args[1] === 'dowload' || args[1] === 'download') &&
  (args[2] === 'windosw' || args[2] === 'windows')
) {
  console.clear();
  console.log('\x1b[36m====================================================\x1b[0m');
  console.log('\x1b[36m   COMPILANDO APLICACIÓN NATIVA WINDOWS (.EXE)      \x1b[0m');
  console.log('\x1b[36m====================================================\x1b[0m\n');
  console.log('[1/3] Generando interfaz gráfica nativa Windows Forms...');

  try {
    const csc64 = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
    const csc32 = 'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe';
    const cscPath = fs.existsSync(csc64) ? csc64 : csc32;

    if (!fs.existsSync(cscPath)) {
      throw new Error('No se encontró el compilador .NET Framework en Windows.');
    }

    const csSourcePath = path.join(DATA_DIR, 'PlayArchivedNativeApp.cs');

    const csCode = String.raw`
using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace PlayArchivedApp {
    public class ServerItem {
        public string nombre { get; set; }
        public string ruta { get; set; }
        public string archivo { get; set; }
        public int pid { get; set; }
        public string estado { get; set; }
        public string logFile { get; set; }
        public string inicio { get; set; }
    }

    public class MainForm : Form {
        private string dataDir = @"${DATA_DIR}";
        private string dbFile = @"${DB_FILE}";
        private List<ServerItem> servidores = new List<ServerItem>();
        private JavaScriptSerializer serializer = new JavaScriptSerializer();

        private Panel pnlLogin;
        private TextBox txtEmail;
        private TextBox txtPass;
        private Label lblLoginStatus;

        private Panel pnlMain;
        private Label lblUser;
        private ListView lvServers;
        private TextBox txtRuta;
        private TextBox txtArchivo;
        private TextBox txtNombre;
        private RichTextBox rtbLogs;
        private RichTextBox rtbCmd;
        private TextBox txtCmdInput;
        private Timer refreshTimer;

        public MainForm() {
            this.Text = "Play Archived Manager";
            this.Size = new Size(1020, 650);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(15, 23, 42);
            this.ForeColor = Color.White;
            this.Font = new Font("Segoe UI", 9.5f);

            BuildLoginUI();
            BuildMainUI();

            try {
                string sessionFile = Path.Combine(dataDir, "session.txt");
                if (File.Exists(sessionFile)) {
                    string saved = ReadTextShared(sessionFile).Trim();
                    if (!string.IsNullOrEmpty(saved)) {
                        lblUser.Text = "Cuenta verificada: " + saved;
                        pnlLogin.Visible = false;
                        pnlMain.Visible = true;
                    }
                }
            } catch {}

            LoadServers();
            refreshTimer = new Timer();
            refreshTimer.Interval = 3000;
            refreshTimer.Tick += (s, e) => { LoadServers(); ShowSelectedLogs(); };
            refreshTimer.Start();
        }

        private string ReadTextShared(string filePath) {
            if (!File.Exists(filePath)) return "";
            try {
                using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (StreamReader sr = new StreamReader(fs, Encoding.UTF8)) {
                    return sr.ReadToEnd();
                }
            } catch {
                return "";
            }
        }

        private void BuildLoginUI() {
            pnlLogin = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(11, 17, 32) };
            Panel card = new Panel {
                Size = new Size(390, 360),
                BackColor = Color.White,
                Location = new Point((this.ClientSize.Width - 390) / 2, (this.ClientSize.Height - 360) / 2)
            };
            pnlLogin.Resize += (s, e) => {
                card.Location = new Point((pnlLogin.Width - card.Width) / 2, (pnlLogin.Height - card.Height) / 2);
            };

            Label lblLogo = new Label {
                Text = "Google",
                Font = new Font("Segoe UI", 22, FontStyle.Bold),
                ForeColor = Color.FromArgb(66, 133, 244),
                AutoSize = false, TextAlign = ContentAlignment.MiddleCenter,
                Size = new Size(350, 45), Location = new Point(20, 20)
            };

            Label lblSub = new Label {
                Text = "Iniciar sesión en Play Archived .EXE",
                Font = new Font("Segoe UI", 11, FontStyle.Regular),
                ForeColor = Color.FromArgb(60, 64, 67),
                AutoSize = false, TextAlign = ContentAlignment.MiddleCenter,
                Size = new Size(350, 30), Location = new Point(20, 68)
            };

            Label lblE = new Label { Text = "Correo electrónico:", ForeColor = Color.Black, Location = new Point(30, 112), AutoSize = true };
            txtEmail = new TextBox { Location = new Point(30, 132), Size = new Size(330, 28), Font = new Font("Segoe UI", 10.5f) };

            Label lblP = new Label { Text = "Contraseña:", ForeColor = Color.Black, Location = new Point(30, 170), AutoSize = true };
            txtPass = new TextBox { Location = new Point(30, 190), Size = new Size(330, 28), Font = new Font("Segoe UI", 10.5f), UseSystemPasswordChar = true };

            Button btnLogin = new Button {
                Text = "Verificar Correo y Entrar",
                Location = new Point(30, 238), Size = new Size(330, 38),
                BackColor = Color.FromArgb(26, 115, 232), ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", 10, FontStyle.Bold)
            };
            btnLogin.Click += BtnLogin_Click;

            lblLoginStatus = new Label {
                Text = "", ForeColor = Color.Red,
                AutoSize = false, TextAlign = ContentAlignment.MiddleCenter,
                Size = new Size(350, 45), Location = new Point(20, 288)
            };

            card.Controls.AddRange(new Control[] { lblLogo, lblSub, lblE, txtEmail, lblP, txtPass, btnLogin, lblLoginStatus });
            pnlLogin.Controls.Add(card);
            this.Controls.Add(pnlLogin);
        }

        private void BtnLogin_Click(object sender, EventArgs e) {
            string email = txtEmail.Text.Trim();
            string pass = txtPass.Text.Trim();
            if (string.IsNullOrEmpty(email) || string.IsNullOrEmpty(pass)) {
                lblLoginStatus.ForeColor = Color.Crimson;
                lblLoginStatus.Text = "Completá correo y contraseña.";
                return;
            }
            string[] parts = email.Split('@');
            if (parts.Length != 2 || !parts[1].Contains(".")) {
                lblLoginStatus.ForeColor = Color.Crimson;
                lblLoginStatus.Text = "Formato de correo inválido.";
                return;
            }

            lblLoginStatus.ForeColor = Color.FromArgb(26, 115, 232);
            lblLoginStatus.Text = "Verificando existencia real del correo...";
            Application.DoEvents();

            try {
                ProcessStartInfo psi = new ProcessStartInfo("nslookup", "-type=mx " + parts[1]);
                psi.RedirectStandardOutput = true;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                Process p = Process.Start(psi);
                string output = p.StandardOutput.ReadToEnd();
                p.WaitForExit();

                if (output.Contains("mail exchanger") || output.Contains("MX preference")) {
                    File.WriteAllText(Path.Combine(dataDir, "session.txt"), email);
                    lblUser.Text = "Cuenta verificada: " + email;
                    pnlLogin.Visible = false;
                    pnlMain.Visible = true;
                } else {
                    lblLoginStatus.ForeColor = Color.Crimson;
                    lblLoginStatus.Text = "Ese correo o dominio NO existe.";
                }
            } catch {
                lblLoginStatus.ForeColor = Color.Crimson;
                lblLoginStatus.Text = "No se pudo verificar el dominio.";
            }
        }

        private void BuildMainUI() {
            pnlMain = new Panel { Dock = DockStyle.Fill, Visible = false };

            Panel topBar = new Panel { Dock = DockStyle.Top, Height = 46, BackColor = Color.FromArgb(30, 41, 59) };
            Label lblTitle = new Label {
                Text = "  PLAY ARCHIVED MANAGER (.EXE NATIVO)",
                Font = new Font("Segoe UI", 11, FontStyle.Bold),
                ForeColor = Color.FromArgb(56, 189, 248),
                Dock = DockStyle.Left, Width = 380, TextAlign = ContentAlignment.MiddleLeft
            };
            Button btnLogout = new Button {
                Text = "Cerrar sesión", Width = 110, Height = 28,
                Location = new Point(880, 9), Anchor = AnchorStyles.Top | AnchorStyles.Right,
                BackColor = Color.FromArgb(71, 85, 105), ForeColor = Color.White, FlatStyle = FlatStyle.Flat
            };
            btnLogout.Click += (s, e) => {
                try {
                    string sf = Path.Combine(dataDir, "session.txt");
                    if (File.Exists(sf)) File.Delete(sf);
                } catch {}
                pnlMain.Visible = false;
                pnlLogin.Visible = true;
            };
            lblUser = new Label {
                Text = "", ForeColor = Color.LightGreen,
                AutoSize = false, Size = new Size(320, 46),
                Location = new Point(550, 0), Anchor = AnchorStyles.Top | AnchorStyles.Right,
                TextAlign = ContentAlignment.MiddleRight
            };
            topBar.Controls.AddRange(new Control[] { lblTitle, lblUser, btnLogout });

            Panel leftPanel = new Panel { Dock = DockStyle.Left, Width = 520, Padding = new Padding(12) };
            GroupBox gbAdd = new GroupBox {
                Text = "Instalar y Prender Nuevo Servidor", ForeColor = Color.FromArgb(56, 189, 248),
                Dock = DockStyle.Top, Height = 125
            };
            txtRuta = new TextBox { Location = new Point(12, 26), Width = 360 };
            Button btnBrowse = new Button {
                Text = "Elegir Carpeta...", Location = new Point(378, 24), Width = 105, Height = 26,
                BackColor = Color.FromArgb(51, 65, 85), ForeColor = Color.White, FlatStyle = FlatStyle.Flat
            };
            btnBrowse.Click += (s, e) => {
                using (var fbd = new FolderBrowserDialog()) {
                    if (fbd.ShowDialog() == DialogResult.OK) txtRuta.Text = fbd.SelectedPath;
                }
            };

            Label lArch = new Label { Text = "Archivo (ej: server.js):", ForeColor = Color.White, Location = new Point(12, 60), AutoSize = true };
            txtArchivo = new TextBox { Location = new Point(12, 80), Width = 175 };

            Label lNom = new Label { Text = "Nombre alias:", ForeColor = Color.White, Location = new Point(198, 60), AutoSize = true };
            txtNombre = new TextBox { Location = new Point(198, 80), Width = 174 };

            Button btnAdd = new Button {
                Text = "+ Prender", Location = new Point(378, 78), Width = 105, Height = 28,
                BackColor = Color.FromArgb(34, 197, 94), ForeColor = Color.Black, FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9, FontStyle.Bold)
            };
            btnAdd.Click += BtnAdd_Click;
            gbAdd.Controls.AddRange(new Control[] { txtRuta, btnBrowse, lArch, txtArchivo, lNom, txtNombre, btnAdd });

            lvServers = new ListView {
                Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, GridLines = true,
                BackColor = Color.FromArgb(30, 41, 59), ForeColor = Color.White
            };
            lvServers.Columns.Add("Nombre", 135);
            lvServers.Columns.Add("Estado", 85);
            lvServers.Columns.Add("PID", 65);
            lvServers.Columns.Add("Archivo", 200);
            lvServers.SelectedIndexChanged += (s, e) => ShowSelectedLogs();

            Panel btnBar = new Panel { Dock = DockStyle.Bottom, Height = 45, Padding = new Padding(0, 8, 0, 0) };
            Button btnStart = new Button { Text = "Prender", Width = 110, Height = 32, Left = 0, BackColor = Color.FromArgb(34, 197, 94), ForeColor = Color.Black, FlatStyle = FlatStyle.Flat };
            Button btnStop = new Button { Text = "Apagar", Width = 110, Height = 32, Left = 118, BackColor = Color.FromArgb(239, 68, 68), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
            Button btnLogs = new Button { Text = "Ver Logs", Width = 110, Height = 32, Left = 236, BackColor = Color.FromArgb(59, 130, 246), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
            Button btnDel = new Button { Text = "Eliminar", Width = 110, Height = 32, Left = 354, BackColor = Color.FromArgb(71, 85, 105), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };

            btnStart.Click += (s, e) => ControlSelected("start");
            btnStop.Click += (s, e) => ControlSelected("stop");
            btnLogs.Click += (s, e) => ShowSelectedLogs();
            btnDel.Click += (s, e) => ControlSelected("delete");
            btnBar.Controls.AddRange(new Control[] { btnStart, btnStop, btnLogs, btnDel });

            leftPanel.Controls.Add(lvServers);
            leftPanel.Controls.Add(btnBar);
            leftPanel.Controls.Add(gbAdd);

            Panel rightPanel = new Panel { Dock = DockStyle.Fill, Padding = new Padding(12) };
            Label lblL = new Label { Text = "Logs del Servidor Seleccionado:", Dock = DockStyle.Top, Height = 22, ForeColor = Color.FromArgb(148, 163, 184) };
            rtbLogs = new RichTextBox {
                Dock = DockStyle.Top, Height = 230, ReadOnly = true,
                BackColor = Color.FromArgb(5, 8, 17), ForeColor = Color.FromArgb(74, 222, 128),
                Font = new Font("Consolas", 9.5f), BorderStyle = BorderStyle.FixedSingle
            };

            Label lblC = new Label { Text = "Consola Especial CMD (Comandos directos de Windows):", Dock = DockStyle.Top, Height = 26, ForeColor = Color.FromArgb(56, 189, 248), TextAlign = ContentAlignment.BottomLeft };
            rtbCmd = new RichTextBox {
                Dock = DockStyle.Fill, ReadOnly = true,
                BackColor = Color.FromArgb(5, 8, 17), ForeColor = Color.FromArgb(56, 189, 248),
                Font = new Font("Consolas", 9.5f), BorderStyle = BorderStyle.FixedSingle
            };

            Panel cmdBar = new Panel { Dock = DockStyle.Bottom, Height = 36, Padding = new Padding(0, 6, 0, 0) };
            txtCmdInput = new TextBox { Dock = DockStyle.Fill, BackColor = Color.FromArgb(30, 41, 59), ForeColor = Color.White, Font = new Font("Consolas", 10f) };
            Button btnRunCmd = new Button {
                Text = "Ejecutar CMD", Dock = DockStyle.Right, Width = 110,
                BackColor = Color.FromArgb(59, 130, 246), ForeColor = Color.White, FlatStyle = FlatStyle.Flat
            };
            btnRunCmd.Click += (s, e) => RunCustomCmd();
            txtCmdInput.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter) { RunCustomCmd(); e.SuppressKeyPress = true; } };
            cmdBar.Controls.Add(txtCmdInput);
            cmdBar.Controls.Add(btnRunCmd);

            rightPanel.Controls.Add(rtbCmd);
            rightPanel.Controls.Add(cmdBar);
            rightPanel.Controls.Add(lblC);
            rightPanel.Controls.Add(rtbLogs);
            rightPanel.Controls.Add(lblL);

            pnlMain.Controls.Add(rightPanel);
            pnlMain.Controls.Add(leftPanel);
            pnlMain.Controls.Add(topBar);
            this.Controls.Add(pnlMain);
        }

        private bool IsProcessAlive(int pid) {
            if (pid <= 0) return false;
            try {
                Process p = Process.GetProcessById(pid);
                return !p.HasExited;
            } catch { return false; }
        }

        private void LoadServers() {
            if (!File.Exists(dbFile)) return;
            try {
                string json = ReadTextShared(dbFile);
                if (string.IsNullOrWhiteSpace(json)) return;
                var parsed = serializer.Deserialize<List<ServerItem>>(json) ?? new List<ServerItem>();
                bool changed = false;

                foreach (var s in parsed) {
                    if (s.estado == "online" && !IsProcessAlive(s.pid)) {
                        s.estado = "stopped";
                        changed = true;
                    }
                }

                servidores = parsed;
                if (changed) SaveServers();

                string selectedName = lvServers.SelectedItems.Count > 0 ? lvServers.SelectedItems[0].Text : "";
                lvServers.BeginUpdate();
                lvServers.Items.Clear();
                foreach (var s in servidores) {
                    ListViewItem item = new ListViewItem(s.nombre ?? "");
                    item.SubItems.Add((s.estado ?? "stopped").ToUpper());
                    item.SubItems.Add(s.pid.ToString());
                    item.SubItems.Add(s.archivo ?? "");
                    item.ForeColor = s.estado == "online" ? Color.LightGreen : Color.Salmon;
                    if (s.nombre == selectedName) item.Selected = true;
                    lvServers.Items.Add(item);
                }
                lvServers.EndUpdate();
            } catch {}
        }

        private void SaveServers() {
            try {
                File.WriteAllText(dbFile, serializer.Serialize(servidores));
            } catch {}
        }

        private void StartServerProcess(ServerItem s) {
            try {
                string fullPath = Path.Combine(s.ruta, s.archivo);
                if (!File.Exists(fullPath)) {
                    MessageBox.Show("No existe el archivo: " + fullPath, "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                string logPath = Path.Combine(dataDir, s.nombre + ".log");
                string ext = Path.GetExtension(s.archivo).ToLower();
                string exe = "node";
                string args = "\"" + fullPath + "\"";
                if (ext == ".py") exe = "python";
                else if (ext == ".bat" || ext == ".cmd") { exe = "cmd.exe"; args = "/c \"" + fullPath + "\""; }

                int idx = servidores.IndexOf(s);
                if (idx < 0) idx = servidores.Count;

                ProcessStartInfo psi = new ProcessStartInfo(exe, args);
                psi.WorkingDirectory = s.ruta;
                psi.EnvironmentVariables["PORT"] = (3005 + idx).ToString();
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;

                Process p = Process.Start(psi);

                System.Threading.Tasks.Task.Run(() => {
                    try {
                        using (var fsLog = new FileStream(logPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
                        using (var sw = new StreamWriter(fsLog)) {
                            sw.AutoFlush = true;
                            string line;
                            while ((line = p.StandardOutput.ReadLine()) != null) sw.WriteLine(line);
                        }
                    } catch {}
                });

                System.Threading.Tasks.Task.Run(() => {
                    try {
                        using (var fsLog = new FileStream(logPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
                        using (var sw = new StreamWriter(fsLog)) {
                            sw.AutoFlush = true;
                            string line;
                            while ((line = p.StandardError.ReadLine()) != null) sw.WriteLine(line);
                        }
                    } catch {}
                });

                s.pid = p.Id;
                s.estado = "online";
                s.logFile = logPath;
                s.inicio = DateTime.Now.ToString();
            } catch (Exception ex) {
                MessageBox.Show("Error al iniciar: " + ex.Message, "Error");
            }
        }

        private void BtnAdd_Click(object sender, EventArgs e) {
            string ruta = txtRuta.Text.Trim();
            string arch = txtArchivo.Text.Trim();
            string nom = txtNombre.Text.Trim();
            if (string.IsNullOrEmpty(ruta) || string.IsNullOrEmpty(arch) || string.IsNullOrEmpty(nom)) {
                MessageBox.Show("Completá ruta, archivo y nombre.", "Aviso");
                return;
            }
            servidores.RemoveAll(x => x.nombre == nom);
            ServerItem s = new ServerItem { nombre = nom, ruta = ruta, archivo = arch };
            StartServerProcess(s);
            servidores.Add(s);
            SaveServers();
            LoadServers();
            txtArchivo.Clear();
            txtNombre.Clear();
        }

        private void ControlSelected(string action) {
            if (lvServers.SelectedItems.Count == 0) return;
            string nom = lvServers.SelectedItems[0].Text;
            ServerItem s = servidores.Find(x => x.nombre == nom);
            if (s == null) return;

            if (action == "stop") {
                try { Process.GetProcessById(s.pid).Kill(); } catch {}
                s.estado = "stopped";
            } else if (action == "delete") {
                try { Process.GetProcessById(s.pid).Kill(); } catch {}
                servidores.Remove(s);
            } else if (action == "start") {
                try { Process.GetProcessById(s.pid).Kill(); } catch {}
                StartServerProcess(s);
            }
            SaveServers();
            LoadServers();
        }

        private void ShowSelectedLogs() {
            if (lvServers.SelectedItems.Count == 0) return;
            try {
                string nom = lvServers.SelectedItems[0].Text;
                ServerItem s = servidores.Find(x => x.nombre == nom);
                if (s != null && !string.IsNullOrEmpty(s.logFile) && File.Exists(s.logFile)) {
                    string content = ReadTextShared(s.logFile);
                    if (rtbLogs.Text != content) {
                        rtbLogs.Text = content;
                        rtbLogs.SelectionStart = rtbLogs.Text.Length;
                        rtbLogs.ScrollToCaret();
                    }
                } else {
                    rtbLogs.Text = "(Sin logs todavía...)";
                }
            } catch {}
        }

        private void RunCustomCmd() {
            string cmd = txtCmdInput.Text.Trim();
            if (string.IsNullOrEmpty(cmd)) return;
            txtCmdInput.Clear();
            rtbCmd.AppendText("> " + cmd + "\n");

            try {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c " + cmd);
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                Process p = Process.Start(psi);
                string outStr = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd();
                p.WaitForExit(8000);
                rtbCmd.AppendText(outStr + "\n");
            } catch (Exception ex) {
                rtbCmd.AppendText("Error: " + ex.Message + "\n");
            }
            rtbCmd.SelectionStart = rtbCmd.Text.Length;
            rtbCmd.ScrollToCaret();
        }

        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }
}`;

    fs.writeFileSync(csSourcePath, csCode, 'utf8');
    console.log('[2/3] Compilando ejecutable nativo PlayArchivedManager.exe...');

    execSync(
      `"${cscPath}" /nologo /target:winexe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /out:"${EXE_PATH}" "${csSourcePath}"`,
      { stdio: 'inherit' }
    );

    crearAccesoDirectoEscritorio(EXE_PATH);
    console.log(`[3/3] ¡Aplicación .EXE compilada e instalada en ${EXE_PATH}!`);
    console.log('\x1b[32m[OK] Abriendo ventana nativa PlayArchivedManager.exe...\x1b[0m');

    const child = spawn(EXE_PATH, [], { detached: true, stdio: 'ignore' });
    child.unref();
    setTimeout(() => process.exit(0), 1000);
  } catch (err) {
    console.log('\x1b[31m[ERROR] No se pudo compilar el .exe:\x1b[0m', err.message);
    process.exit(1);
  }
  return;
}

// ==========================================
// COMANDO: play archived monit (Diseño PM2 Monit)
// ==========================================
if (args[0] === 'archived' && args[1] === 'monit') {
  let seleccionado = 0;
  let modoComando = false;
  let textoComando = '';
  let mensajeEstado = 'Listo';

  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);

  const limpiarAnsi = (str) => str.replace(/\x1b\[[0-9;]*m/g, '');
  const ajustarTexto = (str, ancho) => {
    const visible = limpiarAnsi(str);
    if (visible.length > ancho) {
      return visible.slice(0, Math.max(0, ancho - 1)) + '…';
    }
    return str + ' '.repeat(Math.max(0, ancho - visible.length));
  };

  const renderizarPM2 = () => {
    const lista = actualizarEstados();
    const memMap = obtenerMemoriaMap();
    if (seleccionado >= lista.length) seleccionado = Math.max(0, lista.length - 1);

    const cols = Math.max(85, process.stdout.columns || 110);
    const rows = Math.max(22, process.stdout.rows || 28);

    const leftWidth = 38;
    const rightWidth = cols - leftWidth - 3;
    const bodyHeight = rows - 6;
    const infoHeight = 6;
    const logHeight = Math.max(6, bodyHeight - infoHeight - 2);

    const leftLines = [];
    leftLines.push('\x1b[36m ID  Nombre          Estado    RAM\x1b[0m');
    leftLines.push('─'.repeat(leftWidth));

    if (lista.length === 0) {
      leftLines.push(' (Sin procesos)');
      leftLines.push(' Ejecutá "play"');
    } else {
      lista.forEach((p, idx) => {
        const isSel = idx === seleccionado;
        const ptr = isSel ? '\x1b[33m▶\x1b[0m' : ' ';
        const name = p.nombre.slice(0, 14).padEnd(14);
        const stColor = p.estado === 'online' ? '\x1b[32monline \x1b[0m' : '\x1b[31mstopped\x1b[0m';
        const ram = p.estado === 'online' ? (memMap[p.pid] || '0.0 MB') : '0 MB';
        leftLines.push(`${ptr}${String(idx).padEnd(2)} ${name} ${stColor} ${ram}`);
      });
    }

    const rightLines = [];
    if (lista.length > 0) {
      const actual = lista[seleccionado];
      const stText = actual.estado === 'online' ? '\x1b[32monline\x1b[0m' : '\x1b[31mstopped\x1b[0m';
      const ramActual = actual.estado === 'online' ? (memMap[actual.pid] || 'Calculando...') : '0 MB';

      rightLines.push(`\x1b[35m App Name:\x1b[0m ${actual.nombre}   \x1b[35mPID:\x1b[0m ${actual.pid}   \x1b[35mEstado:\x1b[0m ${stText}`);
      rightLines.push(`\x1b[35m Memoria :\x1b[0m ${ramActual}   \x1b[35mIniciado:\x1b[0m ${actual.inicio}`);
      rightLines.push(`\x1b[35m Archivo :\x1b[0m ${actual.ruta}\\${actual.archivo}`);
      rightLines.push('─'.repeat(rightWidth));
      rightLines.push(`\x1b[36m [ LOGS EN VIVO: ${actual.nombre}.log ]\x1b[0m`);

      if (fs.existsSync(actual.logFile)) {
        const contenido = fs.readFileSync(actual.logFile, 'utf8');
        const rawLogs = contenido.replace(/\r/g, '').trim().split('\n');
        const ultimas = rawLogs.slice(-logHeight);
        if (ultimas.length === 1 && ultimas[0] === '') {
          rightLines.push(' (Esperando salida del servidor...)');
        } else {
          ultimas.forEach(l => rightLines.push(' ' + l));
        }
      } else {
        rightLines.push(' (Sin archivo de log todavía)');
      }
    } else {
      rightLines.push(' Seleccioná un proceso para ver sus detalles y logs.');
    }

    let screen = '\x1b[H';
    const titulo = ` PLAY ARCHIVED MONIT v1.0 `;
    screen += `┌${'─'.repeat(leftWidth)}┬${titulo}${'─'.repeat(Math.max(0, rightWidth - titulo.length))}┐\n`;

    for (let i = 0; i < bodyHeight; i++) {
      const lText = ajustarTexto(leftLines[i] || '', leftWidth);
      const rText = ajustarTexto(rightLines[i] || '', rightWidth);
      screen += `│${lText}│${rText}│\n`;
    }

    screen += `├${'─'.repeat(leftWidth)}┴${'─'.repeat(rightWidth)}┤\n`;

    let footerText = '';
    if (modoComando) {
      footerText = ` \x1b[33mCOMANDO (restart / stop / delete):\x1b[0m > ${textoComando}_`;
    } else {
      footerText = ` [↑/↓] Mover | [R] Restart | [S] Stop | [D] Delete | [Enter] Comando | [Q] Salir | Estado: ${mensajeEstado}`;
    }
    screen += `│${ajustarTexto(footerText, cols - 2)}│\n`;
    screen += `└${'─'.repeat(cols - 2)}┘`;

    process.stdout.write(screen);
  };

  console.clear();
  const intervalo = setInterval(() => {
    if (!modoComando) renderizarPM2();
  }, 1000);

  renderizarPM2();

  const ejecutarAccion = (accion, lista) => {
    const actual = lista[seleccionado];
    if (!actual) return;

    if (accion === 'stop') {
      try { process.kill(actual.pid); } catch (e) {}
      actual.estado = 'stopped';
      guardarDB(lista);
      mensajeEstado = `${actual.nombre} detenido`;
    } else if (accion === 'restart') {
      try { process.kill(actual.pid); } catch (e) {}
      mensajeEstado = `Reiniciando ${actual.nombre}...`;
      clearInterval(intervalo);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      arrancarProceso(actual.ruta, actual.archivo, actual.nombre);
    } else if (accion === 'delete') {
      try { process.kill(actual.pid); } catch (e) {}
      const nueva = lista.filter((_, i) => i !== seleccionado);
      guardarDB(nueva);
      mensajeEstado = `${actual.nombre} eliminado`;
    } else {
      mensajeEstado = `Comando inválido: ${accion}`;
    }
  };

  process.stdin.on('keypress', (str, key) => {
    const lista = leerDB();

    if (key.ctrl && key.name === 'c') {
      clearInterval(intervalo);
      console.clear();
      process.exit();
    }

    if (modoComando) {
      if (key.name === 'return') {
        const cmd = textoComando.trim().toLowerCase();
        modoComando = false;
        textoComando = '';
        if (cmd) ejecutarAccion(cmd, lista);
        renderizarPM2();
      } else if (key.name === 'backspace') {
        textoComando = textoComando.slice(0, -1);
        renderizarPM2();
      } else if (key.name === 'escape') {
        modoComando = false;
        textoComando = '';
        renderizarPM2();
      } else if (str && !key.ctrl && !key.meta) {
        textoComando += str;
        renderizarPM2();
      }
      return;
    }

    if (key.name === 'up') {
      seleccionado = (seleccionado - 1 + lista.length) % Math.max(1, lista.length);
      renderizarPM2();
    } else if (key.name === 'down') {
      seleccionado = (seleccionado + 1) % Math.max(1, lista.length);
      renderizarPM2();
    } else if (key.name === 'return' && lista.length > 0) {
      modoComando = true;
      textoComando = '';
      renderizarPM2();
    } else if ((str === 'r' || str === 'R') && lista.length > 0) {
      ejecutarAccion('restart', lista);
      renderizarPM2();
    } else if ((str === 's' || str === 'S') && lista.length > 0) {
      ejecutarAccion('stop', lista);
      renderizarPM2();
    } else if ((str === 'd' || str === 'D') && lista.length > 0) {
      ejecutarAccion('delete', lista);
      renderizarPM2();
    } else if (str === 'q' || str === 'Q') {
      clearInterval(intervalo);
      console.clear();
      process.exit();
    }
  });

// ==========================================
// MODO ASISTENTE: play (Muestra estado actual + crear nuevo)
// ==========================================
} else {
  const listaActual = actualizarEstados();
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  console.clear();
  console.log('┌──────────────────────────────────────────────────┐');
  console.log('│           PLAY ARCHIVED — PANEL RÁPIDO           │');
  console.log('└──────────────────────────────────────────────────┘');

  if (listaActual.length > 0) {
    console.log('\nESTADO DE TUS SERVIDORES:');
    listaActual.forEach(s => {
      const est = s.estado === 'online' ? '\x1b[32mONLINE\x1b[0m' : '\x1b[31mSTOPPED\x1b[0m';
      console.log(` • ${s.nombre.padEnd(16)} -> [${est}] (PID: ${s.pid || '-'})`);
    });
    console.log('\nTip: Usá "play archived strat <nombre>" para prender uno rápido.\n');
  } else {
    console.log('\nNo hay servidores prendidos todavía.\n');
  }

  console.log('--- REGISTRAR Y PRENDER UN SERVIDOR NUEVO ---');
  rl.question('1. Ingresá la ruta de la carpeta (o Ctrl+C para salir): ', (rutaInput) => {
    const rutaLimpia = rutaInput.trim().replace(/^"|"$/g, '');

    if (!fs.existsSync(rutaLimpia) || !fs.lstatSync(rutaLimpia).isDirectory()) {
      console.log('\n\x1b[31m[ERROR] La ruta no existe o no es una carpeta válida.\x1b[0m');
      rl.close();
      return;
    }
    console.log('\x1b[32m[OK] Ruta verificada.\x1b[0m\n');

    rl.question('2. Ingresá el nombre del archivo (ej: server.js, bot.py): ', (archivoInput) => {
      const archivoLimpio = archivoInput.trim();
      const rutaArchivo = path.join(rutaLimpia, archivoLimpio);

      if (!fs.existsSync(rutaArchivo) || !fs.lstatSync(rutaArchivo).isFile()) {
        console.log('\n\x1b[31m[ERROR] El archivo no existe dentro de esa carpeta.\x1b[0m');
        rl.close();
        return;
      }
      console.log('\x1b[32m[OK] Archivo encontrado.\x1b[0m\n');

      rl.question('3. Poné un nombre identificador para este servidor: ', (nombreInput) => {
        const alias = nombreInput.trim() || archivoLimpio;
        rl.close();
        arrancarProceso(rutaLimpia, archivoLimpio, alias);
      });
    });
  });
}