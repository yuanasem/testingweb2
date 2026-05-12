// =====================================================
// ALUR BARU:
// dashboard.html = login akun
// index.html     = dashboard ECG setelah login
// =====================================================

const TOKEN_KEY = "token";
const USER_KEY = "ecg_current_user";
const USERS_KEY = "ecg_users";

// false = user harus login dulu dari dashboard.html
const AUTO_LOGIN_DUMMY = false;

const DUMMY_USER = {
  username: "Demo User ECG",
  email: "demo@ecg.com",
  password: "demo123"
};

const MQTT_CONFIG = {
  broker: "easweb.up.railway.app",
  port: 443,
  path: "/mqtt",
  useSSL: true,
  topics: ["esp32/lead1", "esp32/lead2", "esp32/lead3"]
};

const USE_DUMMY_STREAM_WHEN_MQTT_FAILS = true;

function getUsers() {
  return JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function seedDummyUser() {
  const users = getUsers();
  const exists = users.some(user => user.email === DUMMY_USER.email);

  if (!exists) {
    users.push(DUMMY_USER);
    saveUsers(users);
  }
}

function setSession(user) {
  localStorage.setItem(TOKEN_KEY, "dummy-token-" + Date.now());
  localStorage.setItem(USER_KEY, JSON.stringify({
    username: user.username,
    email: user.email
  }));
}

function getSessionUser() {
  return JSON.parse(localStorage.getItem(USER_KEY) || "null");
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.href = "dashboard.html";
}

function redirectToIndex() {
  window.location.href = "index.html";
}

function redirectToDashboardLogin() {
  window.location.href = "dashboard.html";
}

function showAuthMessage(type, message) {
  const box = document.getElementById("authMessage");
  if (!box) return;

  box.className = "auth-message show " + type;
  box.textContent = message;
}

function initLoginPage() {
  seedDummyUser();

  const hasToken = Boolean(localStorage.getItem(TOKEN_KEY));

  if (hasToken) {
    redirectToIndex();
    return;
  }

  if (AUTO_LOGIN_DUMMY) {
    setSession(DUMMY_USER);
    redirectToIndex();
    return;
  }

  const authForm = document.getElementById("authForm");
  const authTitle = document.getElementById("authTitle");
  const authBtn = document.getElementById("authBtn");
  const loginTab = document.getElementById("loginTab");
  const signupTab = document.getElementById("signupTab");
  const usernameGroup = document.getElementById("usernameGroup");
  const usernameInput = document.getElementById("username");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const demoLoginBtn = document.getElementById("demoLoginBtn");
  const togglePassword = document.getElementById("togglePassword");

  let isLoginMode = true;

  emailInput.value = DUMMY_USER.email;
  passwordInput.value = DUMMY_USER.password;

  function setMode(loginMode) {
    isLoginMode = loginMode;

    loginTab.classList.toggle("active", isLoginMode);
    signupTab.classList.toggle("active", !isLoginMode);
    usernameGroup.classList.toggle("hidden", isLoginMode);

    authTitle.textContent = isLoginMode ? "Login Dashboard" : "Sign Up Akun";
    authBtn.textContent = isLoginMode ? "Masuk ke Index" : "Daftar Akun";
    passwordInput.setAttribute("autocomplete", isLoginMode ? "current-password" : "new-password");
  }

  loginTab.addEventListener("click", () => setMode(true));
  signupTab.addEventListener("click", () => setMode(false));

  togglePassword.addEventListener("click", () => {
    const visible = passwordInput.type === "text";
    passwordInput.type = visible ? "password" : "text";
    togglePassword.textContent = visible ? "Lihat" : "Sembunyi";
  });

  demoLoginBtn.addEventListener("click", () => {
    setSession(DUMMY_USER);
    redirectToIndex();
  });

  authForm.addEventListener("submit", event => {
    event.preventDefault();

    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;
    const username = usernameInput.value.trim();

    if (!email || !password) {
      showAuthMessage("error", "Email dan password wajib diisi.");
      return;
    }

    if (password.length < 6) {
      showAuthMessage("error", "Password minimal 6 karakter.");
      return;
    }

    const users = getUsers();

    if (isLoginMode) {
      const foundUser = users.find(user => user.email === email && user.password === password);

      if (!foundUser) {
        showAuthMessage("error", "Email atau password belum cocok. Gunakan akun dummy atau daftar akun dulu.");
        return;
      }

      setSession(foundUser);
      redirectToIndex();
      return;
    }

    if (!username) {
      showAuthMessage("error", "Username wajib diisi saat Sign Up.");
      return;
    }

    const emailExists = users.some(user => user.email === email);
    if (emailExists) {
      showAuthMessage("error", "Email sudah terdaftar. Silakan login.");
      setMode(true);
      return;
    }

    users.push({ username, email, password });
    saveUsers(users);

    showAuthMessage("success", "Akun berhasil dibuat. Sekarang login untuk masuk ke index.");
    setMode(true);
    emailInput.value = email;
    passwordInput.value = password;
  });
}

function initIndexPage() {
  seedDummyUser();

  if (!localStorage.getItem(TOKEN_KEY)) {
    redirectToDashboardLogin();
    return;
  }

  const user = getSessionUser() || DUMMY_USER;
  const welcomeUser = document.getElementById("welcomeUser");
  const logoutBtn = document.getElementById("logoutBtn");

  if (welcomeUser) {
    welcomeUser.textContent = "Selamat datang, " + (user.username || user.email);
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", logout);
  }

  initECGDashboard();
}

function initECGDashboard() {
  const ctxMain = document.getElementById("ecgChartMain");
  const ctxAug = document.getElementById("ecgChartAug");
  const statusBadge = document.getElementById("conn-status");
  const recordLog = document.getElementById("recordLog");
  const recordBtn = document.getElementById("recordBtn");
  const exportBtn = document.getElementById("exportBtn");
  const recordStatus = document.getElementById("recordStatus");
  const dataCount = document.getElementById("dataCount");
  const dataSource = document.getElementById("dataSource");

  if (!ctxMain || !ctxAug || typeof Chart === "undefined") return;

  let isRecording = false;
  let recordedData = [["Timestamp", "Lead", "Value", "Source"]];
  let lastLeads = { L1: 0, L2: 0, L3: 0 };
  let mqttConnected = false;
  let dummyInterval = null;

  const MAX_DATA_POINTS = 120;
  const labels = Array(MAX_DATA_POINTS).fill("");

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: { intersect: false, mode: "index" },
    plugins: {
      legend: {
        labels: {
          usePointStyle: true,
          boxWidth: 8,
          color: "#334155",
          font: { weight: "700" }
        }
      }
    },
    scales: {
      x: {
        grid: { color: "rgba(148, 163, 184, 0.12)" },
        ticks: { display: false }
      },
      y: {
        suggestedMin: -1.8,
        suggestedMax: 1.8,
        grid: { color: "rgba(148, 163, 184, 0.18)" },
        ticks: { color: "#64748b" }
      }
    }
  };

  const ecgChart = new Chart(ctxMain.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Lead I", data: [], borderColor: "#2563eb", borderWidth: 2, pointRadius: 0, tension: 0.28 },
        { label: "Lead II", data: [], borderColor: "#2a9d8f", borderWidth: 2, pointRadius: 0, tension: 0.28 },
        { label: "Lead III", data: [], borderColor: "#f9c74f", borderWidth: 2, pointRadius: 0, tension: 0.28 }
      ]
    },
    options: chartOptions
  });

  const augChart = new Chart(ctxAug.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "aVR", data: [], borderColor: "#e63946", borderWidth: 2, pointRadius: 0, tension: 0.28 },
        { label: "aVL", data: [], borderColor: "#7c3aed", borderWidth: 2, pointRadius: 0, tension: 0.28 },
        { label: "aVF", data: [], borderColor: "#14b8a6", borderWidth: 2, pointRadius: 0, tension: 0.28 }
      ]
    },
    options: chartOptions
  });

  function setConnectionStatus(type, text) {
    statusBadge.className = "status-badge " + type;
    statusBadge.textContent = text;
  }

  function setSource(text) {
    if (dataSource) dataSource.textContent = text;
  }

  function addLog(message) {
    const p = document.createElement("p");
    p.textContent = "[" + new Date().toLocaleTimeString() + "] " + message;
    recordLog.prepend(p);
  }

  function pushValue(dataset, value) {
    dataset.data.push(value);
    if (dataset.data.length > MAX_DATA_POINTS) {
      dataset.data.shift();
    }
  }

  function updateCharts(l1, l2, l3, source = "MQTT") {
    lastLeads = { L1: l1, L2: l2, L3: l3 };

    pushValue(ecgChart.data.datasets[0], l1);
    pushValue(ecgChart.data.datasets[1], l2);
    pushValue(ecgChart.data.datasets[2], l3);

    const avr = -0.5 * (lastLeads.L1 + lastLeads.L2);
    const avl = lastLeads.L1 - (0.5 * lastLeads.L2);
    const avf = lastLeads.L2 - (0.5 * lastLeads.L1);

    pushValue(augChart.data.datasets[0], avr);
    pushValue(augChart.data.datasets[1], avl);
    pushValue(augChart.data.datasets[2], avf);

    ecgChart.update("none");
    augChart.update("none");

    if (isRecording) {
      const now = new Date().toLocaleTimeString();
      recordedData.push([now, "Lead I", l1.toFixed(4), source]);
      recordedData.push([now, "Lead II", l2.toFixed(4), source]);
      recordedData.push([now, "Lead III", l3.toFixed(4), source]);
      dataCount.textContent = String(recordedData.length - 1);
    }
  }

  function startDummyStream() {
    if (!USE_DUMMY_STREAM_WHEN_MQTT_FAILS || dummyInterval) return;

    let t = 0;
    setConnectionStatus("demo", "Demo Stream");
    setSource("Dummy");
    addLog("Dummy ECG stream aktif karena broker/sensor belum terhubung.");

    dummyInterval = setInterval(() => {
      t += 0.18;

      const spike = Math.exp(-Math.pow((t % 6) - 1.15, 2) * 28);
      const base = Math.sin(t * 2.2) * 0.15 + Math.sin(t * 5.4) * 0.035;

      const l1 = base + spike * 1.25;
      const l2 = base * 0.9 + spike * 1.45 + Math.sin(t * 1.2) * 0.06;
      const l3 = l2 - l1 + Math.sin(t * 1.8) * 0.03;

      updateCharts(l1, l2, l3, "Dummy");
    }, 120);
  }

  function stopDummyStream() {
    if (dummyInterval) {
      clearInterval(dummyInterval);
      dummyInterval = null;
    }
  }

  function connectMQTT() {
    if (typeof Paho === "undefined" || !Paho.MQTT) {
      addLog("Library Paho MQTT belum terbaca. Dashboard memakai dummy stream.");
      startDummyStream();
      return;
    }

    setConnectionStatus("connecting", "Connecting...");
    setSource("MQTT");

    const clientID = "web_monitor_" + Math.random().toString(16).slice(2, 7);
    const client = new Paho.MQTT.Client(
      MQTT_CONFIG.broker,
      Number(MQTT_CONFIG.port),
      MQTT_CONFIG.path,
      clientID
    );

    client.onConnectionLost = event => {
      mqttConnected = false;
      setConnectionStatus("disconnected", "Disconnected");
      addLog("Koneksi MQTT terputus: " + (event.errorMessage || "unknown error"));
      startDummyStream();
      setTimeout(connectMQTT, 5000);
    };

    client.onMessageArrived = message => {
      const value = Number.parseFloat(message.payloadString);
      const topic = message.destinationName;

      if (Number.isNaN(value)) return;

      if (topic === "esp32/lead1") lastLeads.L1 = value;
      if (topic === "esp32/lead2") lastLeads.L2 = value;
      if (topic === "esp32/lead3") lastLeads.L3 = value;

      updateCharts(lastLeads.L1, lastLeads.L2, lastLeads.L3, "MQTT");
    };

    client.connect({
      useSSL: MQTT_CONFIG.useSSL,
      timeout: 10,
      keepAliveInterval: 30,
      onSuccess: () => {
        mqttConnected = true;
        stopDummyStream();
        setConnectionStatus("connected", "Connected");
        setSource("MQTT");
        MQTT_CONFIG.topics.forEach(topic => client.subscribe(topic));
        addLog("Koneksi MQTT berhasil. Menunggu data ESP32...");
      },
      onFailure: error => {
        mqttConnected = false;
        setConnectionStatus("disconnected", "Disconnected");
        addLog("Koneksi MQTT gagal: " + (error.errorMessage || "unknown error"));
        startDummyStream();
        setTimeout(connectMQTT, 5000);
      }
    });

    setTimeout(() => {
      if (!mqttConnected) startDummyStream();
    }, 3000);
  }

  recordBtn.addEventListener("click", () => {
    isRecording = !isRecording;

    if (isRecording) {
      recordedData = [["Timestamp", "Lead", "Value", "Source"]];
      recordBtn.textContent = "Berhenti & Simpan";
      recordStatus.textContent = "Recording";
      dataCount.textContent = "0";
      addLog("Mulai merekam data ECG.");
    } else {
      recordBtn.textContent = "Mulai Rekam";
      recordStatus.textContent = "Standby";
      addLog("Rekaman selesai. Total data: " + (recordedData.length - 1));
    }
  });

  exportBtn.addEventListener("click", () => {
    if (recordedData.length <= 1) {
      alert("Belum ada data yang direkam!");
      return;
    }

    const csvContent = recordedData.map(row => row.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "ECG_Data_" + Date.now() + ".csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addLog("File CSV berhasil diunduh.");
  });

  addLog("Index dashboard siap digunakan.");
  connectMQTT();
}

document.addEventListener("DOMContentLoaded", () => {
  const page = document.body.dataset.page;

  if (page === "login") {
    initLoginPage();
  }

  if (page === "index") {
    initIndexPage();
  }
});
