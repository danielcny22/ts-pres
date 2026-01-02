// Interactive CLI client for Presence WebSocket server

import WebSocket from "ws";
import readline from "readline";
import type {
  ClientToServerMessage,
  ServerToClientMessage,
  PresenceSnapshotMessage,
  PresenceUpdateMessage,
  PresenceUserView,
} from "../server/types.js";

// WebSocket connection
let ws: WebSocket | null = null;
let userId = "";
let deviceId = "";
let heartbeatInterval: NodeJS.Timeout | null = null;

// Create readline interface for user input
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

/**
 * Generate a random device ID
 */
function generateDeviceId(): string {
  return `device-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Format timestamp to readable string
 */
function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString();
}

/**
 * Format status with emoji
 */
function formatStatus(status: string): string {
  const statusMap: Record<string, string> = {
    online: "🟢 online",
    idle: "🟡 idle",
    offline: "⚫ offline",
  };
  return statusMap[status] || status;
}

/**
 * Print presence snapshot as a table
 */
function printSnapshot(message: PresenceSnapshotMessage): void {
  console.log("\n📊 Presence Snapshot:");
  console.log("─".repeat(80));

  if (message.users.length === 0) {
    console.log("No users online");
    return;
  }

  // Print header
  console.log(
    `${"User ID".padEnd(15)} ${"Status".padEnd(15)} ${"Typing".padEnd(8)} ${"Devices".padEnd(8)} Last Seen`
  );
  console.log("─".repeat(80));

  // Print each user
  for (const user of message.users) {
    const typingStr = user.typing ? "✍️ yes" : "no";
    const lastSeenStr = formatTimestamp(user.lastSeen);
    console.log(
      `${user.userId.padEnd(15)} ${formatStatus(user.status).padEnd(15)} ${typingStr.padEnd(8)} ${user.devices.toString().padEnd(8)} ${lastSeenStr}`
    );
  }

  console.log("─".repeat(80));
}

/**
 * Print presence update
 */
function printUpdate(message: PresenceUpdateMessage): void {
  const user = message.user;
  const typingStr = user.typing ? "✍️ typing" : "";
  console.log(
    `\n🔄 Update: ${user.userId} → ${formatStatus(user.status)} ${typingStr} (${user.devices} device${user.devices !== 1 ? "s" : ""})`
  );
}

/**
 * Send message to server
 */
function sendMessage(message: ClientToServerMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  } else {
    console.log("❌ Not connected to server");
  }
}

/**
 * Start heartbeat interval (every 5 seconds)
 */
function startHeartbeat(): void {
  heartbeatInterval = setInterval(() => {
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
 * Handle incoming WebSocket messages
 */
function handleMessage(data: Buffer): void {
  try {
    const message: ServerToClientMessage = JSON.parse(data.toString());

    switch (message.type) {
      case "presenceSnapshot":
        printSnapshot(message);
        break;
      case "presenceUpdate":
        printUpdate(message);
        break;
    }
  } catch (error) {
    console.error("Error parsing message:", error);
  }
}

/**
 * Handle CLI commands
 */
function handleCommand(input: string): void {
  const command = input.trim().toLowerCase();

  switch (command) {
    case "typing on":
      sendMessage({ type: "typing", isTyping: true });
      console.log("✅ Typing: ON");
      break;

    case "typing off":
      sendMessage({ type: "typing", isTyping: false });
      console.log("✅ Typing: OFF");
      break;

    case "idle on":
      sendMessage({ type: "setIdle", idle: true });
      console.log("✅ Idle: ON");
      break;

    case "idle off":
      sendMessage({ type: "setIdle", idle: false });
      console.log("✅ Idle: OFF");
      break;

    case "act":
      sendMessage({ type: "activity" });
      console.log("✅ Activity sent (idle cleared, heartbeat refreshed)");
      break;

    case "q":
    case "quit":
      console.log("👋 Disconnecting...");
      stopHeartbeat();
      if (ws) {
        ws.close();
      }
      rl.close();
      process.exit(0);
      break;

    default:
      if (command) {
        console.log("❌ Unknown command. Available: typing on/off, idle on/off, act, q");
      }
  }
}

/**
 * Connect to WebSocket server
 */
function connect(): void {
  ws = new WebSocket("ws://localhost:3000");

  ws.on("open", () => {
    console.log("✅ Connected to server");

    // Send hello message
    const helloMessage: ClientToServerMessage = {
      type: "hello",
      userId,
      deviceId,
    };
    sendMessage(helloMessage);
    console.log(`👋 Sent hello: userId=${userId}, deviceId=${deviceId}`);

    // Start heartbeat
    startHeartbeat();
    console.log("💓 Heartbeat started (every 5 seconds)");
    console.log("\n📝 Commands: typing on/off, idle on/off, act, q");
    console.log("─".repeat(80));
  });

  ws.on("message", handleMessage);

  ws.on("error", (error) => {
    console.error("❌ WebSocket error:", error.message);
  });

  ws.on("close", () => {
    console.log("\n🔌 Disconnected from server");
    stopHeartbeat();
    rl.close();
    process.exit(0);
  });
}

/**
 * Main: ask for userId and deviceId, then connect
 */
function main(): void {
  console.log("🚀 Presence CLI Client");
  console.log("─".repeat(80));

  rl.question("Enter userId (e.g., daniel): ", (inputUserId) => {
    userId = inputUserId.trim() || "anonymous";
    console.log(`✅ userId: ${userId}`);

    rl.question("Enter deviceId (press Enter for random): ", (inputDeviceId) => {
      deviceId = inputDeviceId.trim() || generateDeviceId();
      console.log(`✅ deviceId: ${deviceId}`);
      console.log("");

      // Connect to server
      connect();

      // Handle CLI commands
      rl.on("line", handleCommand);
    });
  });
}

// Start the client
main();

