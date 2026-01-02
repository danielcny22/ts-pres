// Presence WebSocket client - self-contained

// WebSocket connection state
let ws: WebSocket | null = null;
let userId = "";
let deviceId = "";
let heartbeatInterval: number | null = null;
let typingRenewalInterval: number | null = null;
let isTyping = false;
let isIdle = false;

// Local map of users for quick rendering
const usersMap = new Map<string, {
  userId: string;
  status: "online" | "idle" | "offline";
  typing: boolean;
  devices: number;
  lastSeen: number;
}>();

// DOM element references
let userIdInput: HTMLInputElement;
let deviceIdInput: HTMLInputElement;
let connectBtn: HTMLButtonElement;
let typingBtn: HTMLButtonElement;
let idleBtn: HTMLButtonElement;
let activityBtn: HTMLButtonElement;
let connStatus: HTMLElement;
let presenceList: HTMLElement;

/**
 * Generate a random device ID
 */
function generateDeviceId(): string {
  return `device-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Format timestamp to readable time string
 */
function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = Date.now();
  const diff = now - timestamp;

  // Show relative time if recent
  if (diff < 60000) {
    return "just now";
  } else if (diff < 3600000) {
    const minutes = Math.floor(diff / 60000);
    return `${minutes}m ago`;
  } else {
    return date.toLocaleTimeString();
  }
}

/**
 * Update connection status display
 */
function updateStatus(message: string, isConnected: boolean): void {
  connStatus.textContent = message;
  connStatus.className = isConnected ? "connected" : "disconnected";
}

/**
 * Enable/disable control buttons based on connection state
 */
function setButtonsEnabled(enabled: boolean): void {
  typingBtn.disabled = !enabled;
  idleBtn.disabled = !enabled;
  activityBtn.disabled = !enabled;
  connectBtn.disabled = enabled; // Disable connect when connected
}

/**
 * Send message to WebSocket server
 */
function sendMessage(message: object): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  } else {
    updateStatus("Error: Not connected", false);
  }
}

/**
 * Start heartbeat interval (every 5 seconds)
 */
function startHeartbeat(): void {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
  }
  heartbeatInterval = window.setInterval(() => {
    sendMessage({ type: "heartbeat" });
  }, 5000);
}

/**
 * Stop heartbeat interval
 */
function stopHeartbeat(): void {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

/**
 * Start typing renewal interval (every 2 seconds while typing)
 */
function startTypingRenewal(): void {
  if (typingRenewalInterval) {
    clearInterval(typingRenewalInterval);
  }
  typingRenewalInterval = window.setInterval(() => {
    if (isTyping) {
      sendMessage({ type: "typing", isTyping: true });
    }
  }, 2000);
}

/**
 * Stop typing renewal interval
 */
function stopTypingRenewal(): void {
  if (typingRenewalInterval) {
    clearInterval(typingRenewalInterval);
    typingRenewalInterval = null;
  }
}

/**
 * Render the presence list from the users map
 */
function renderPresenceList(): void {
  const users = Array.from(usersMap.values());

  if (users.length === 0) {
    presenceList.innerHTML = '<div class="empty-state">No users online</div>';
    return;
  }

  // Create table
  let html = `
    <table class="presence-table">
      <thead>
        <tr>
          <th>User ID</th>
          <th>Status</th>
          <th>Typing</th>
          <th>Devices</th>
          <th>Last Seen</th>
        </tr>
      </thead>
      <tbody>
  `;

  // Sort users by status (online first, then idle, then offline)
  const statusOrder = { online: 0, idle: 1, offline: 2 };
  users.sort((a, b) => {
    const statusDiff = statusOrder[a.status] - statusOrder[b.status];
    if (statusDiff !== 0) return statusDiff;
    return a.userId.localeCompare(b.userId);
  });

  // Render each user
  for (const user of users) {
    const statusClass = `status-${user.status}`;
    const typingText = user.typing ? '<span class="typing-indicator">✍️ typing</span>' : '-';
    
    html += `
      <tr>
        <td>${escapeHtml(user.userId)}</td>
        <td><span class="status-badge ${statusClass}">${user.status}</span></td>
        <td>${typingText}</td>
        <td>${user.devices}</td>
        <td>${formatTime(user.lastSeen)}</td>
      </tr>
    `;
  }

  html += `
      </tbody>
    </table>
  `;

  presenceList.innerHTML = html;
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Handle incoming WebSocket messages
 */
function handleMessage(event: MessageEvent): void {
  try {
    const message = JSON.parse(event.data);

    if (message.type === "presenceSnapshot") {
      // Update local map with all users from snapshot
      usersMap.clear();
      for (const user of message.users) {
        usersMap.set(user.userId, user);
      }
      renderPresenceList();
    } else if (message.type === "presenceUpdate") {
      // Update single user in local map
      const user = message.user;
      usersMap.set(user.userId, user);
      renderPresenceList();
    }
  } catch (error) {
    console.error("Error parsing message:", error);
    updateStatus("Error: Invalid message from server", true);
  }
}

/**
 * Connect to WebSocket server
 */
function connect(): void {
  // Get userId and deviceId from inputs
  userId = userIdInput.value.trim();
  if (!userId) {
    updateStatus("Error: User ID is required", false);
    return;
  }

  deviceId = deviceIdInput.value.trim() || generateDeviceId();
  deviceIdInput.value = deviceId; // Show generated deviceId

  // Close existing connection if any
  if (ws) {
    ws.close();
  }

  // Create WebSocket connection
  try {
    ws = new WebSocket("ws://localhost:3000");

    ws.onopen = () => {
      updateStatus("Connected", true);
      setButtonsEnabled(true);

      // Send hello message
      sendMessage({
        type: "hello",
        userId: userId,
        deviceId: deviceId,
      });

      // Start heartbeat
      startHeartbeat();
    };

    ws.onmessage = handleMessage;

    ws.onerror = (error) => {
      console.error("WebSocket error:", error);
      updateStatus("Error: Connection error", false);
    };

    ws.onclose = () => {
      updateStatus("Disconnected", false);
      setButtonsEnabled(false);
      stopHeartbeat();
      stopTypingRenewal();
      ws = null;
    };
  } catch (error) {
    updateStatus("Error: Failed to connect", false);
    console.error("Connection error:", error);
  }
}

/**
 * Handle typing toggle button
 */
function handleTypingToggle(): void {
  isTyping = !isTyping;
  
  // Update button appearance
  if (isTyping) {
    typingBtn.classList.add("active");
    typingBtn.textContent = "Typing (ON)";
    // Start renewal interval
    startTypingRenewal();
    // Send initial typing message
    sendMessage({ type: "typing", isTyping: true });
  } else {
    typingBtn.classList.remove("active");
    typingBtn.textContent = "Typing";
    // Stop renewal interval
    stopTypingRenewal();
    // Send typing off message
    sendMessage({ type: "typing", isTyping: false });
  }
}

/**
 * Handle idle toggle button
 */
function handleIdleToggle(): void {
  isIdle = !isIdle;
  
  // Update button appearance
  if (isIdle) {
    idleBtn.classList.add("active");
    idleBtn.textContent = "Idle (ON)";
  } else {
    idleBtn.classList.remove("active");
    idleBtn.textContent = "Idle";
  }
  
  // Send idle state
  sendMessage({ type: "setIdle", idle: isIdle });
}

/**
 * Handle activity button
 */
function handleActivity(): void {
  sendMessage({ type: "activity" });
}

/**
 * Initialize the application when DOM is ready
 */
function init(): void {
  // Get all required DOM elements
  userIdInput = document.getElementById("userIdInput") as HTMLInputElement;
  deviceIdInput = document.getElementById("deviceIdInput") as HTMLInputElement;
  connectBtn = document.getElementById("connectBtn") as HTMLButtonElement;
  typingBtn = document.getElementById("typingBtn") as HTMLButtonElement;
  idleBtn = document.getElementById("idleBtn") as HTMLButtonElement;
  activityBtn = document.getElementById("activityBtn") as HTMLButtonElement;
  connStatus = document.getElementById("connStatus") as HTMLElement;
  presenceList = document.getElementById("presenceList") as HTMLElement;

  // Verify all elements exist
  if (!userIdInput || !deviceIdInput || !connectBtn || !typingBtn || 
      !idleBtn || !activityBtn || !connStatus || !presenceList) {
    throw new Error("Missing required DOM elements. Check that all IDs exist in index.html");
  }

  // Set up event listeners
  connectBtn.addEventListener("click", connect);
  typingBtn.addEventListener("click", handleTypingToggle);
  idleBtn.addEventListener("click", handleIdleToggle);
  activityBtn.addEventListener("click", handleActivity);

  // Initial state
  updateStatus("Disconnected", false);
  setButtonsEnabled(false);
  renderPresenceList();
}

// Start when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  // DOM already loaded
  init();
}

