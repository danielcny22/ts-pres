// Presence WebSocket server

import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import type {
  ClientToServerMessage,
  ServerToClientMessage,
  HelloMessage,
  HeartbeatMessage,
  ActivityMessage,
  SetIdleMessage,
  TypingMessage,
  PresenceUserView,
} from "./types.js";
import {
  upsertSession,
  heartbeat,
  setIdle,
  setTyping,
  removeSession,
  getAllUserViews,
  computeUserView,
} from "./presenceStore.js";

// Connection info stored per WebSocket
interface ConnectionInfo {
  userId: string;
  deviceId: string;
  authenticated: boolean; // true after receiving hello message
}

// Track all active connections and their info
const connections = new Map<WebSocket, ConnectionInfo>();

// Track previous user views to detect changes
let previousUserViews = new Map<string, PresenceUserView>();

// Get directory paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webDir = path.join(__dirname, "..", "web");

// Content type mapping
const contentTypes: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

/**
 * Get content type for a file based on extension
 */
function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return contentTypes[ext] || "application/octet-stream";
}

/**
 * Serve static files from web directory
 */
function serveStaticFile(req: http.IncomingMessage, res: http.ServerResponse): void {
  // Parse URL
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  let filePath = url.pathname;

  // Default to index.html for root
  if (filePath === "/") {
    filePath = "/index.html";
  }

  // Remove leading slash and resolve path
  const safePath = path.normalize(filePath).replace(/^(\.\.[\/\\])+/, "");
  const fullPath = path.join(webDir, safePath);

  // Ensure path is within web directory (security)
  if (!fullPath.startsWith(webDir)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  // Read and serve file
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      if (err.code === "ENOENT") {
        // File not found
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("404 Not Found");
      } else {
        // Server error
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("500 Internal Server Error");
      }
      return;
    }

    // Serve file with appropriate content type
    const contentType = getContentType(fullPath);
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
}

// Create HTTP server with static file handler
const server = http.createServer((req, res) => {
  // Check if this is a WebSocket upgrade request
  if (req.headers.upgrade === "websocket") {
    // Let WebSocket server handle it
    return;
  }

  // Serve static files
  serveStaticFile(req, res);
});

const PORT = 3000;

// Attach WebSocket server to HTTP server
const wss = new WebSocketServer({ server });

/**
 * Send a message to a WebSocket connection
 * Safely handles connection errors
 */
function sendMessage(ws: WebSocket, message: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(message));
    } catch (error) {
      console.error("Error sending message:", error);
    }
  }
}

/**
 * Broadcast a message to all connected clients
 */
function broadcast(message: ServerToClientMessage): void {
  for (const ws of connections.keys()) {
    sendMessage(ws, message);
  }
}

/**
 * Safely parse JSON message, return null if invalid
 */
function parseMessage(data: string): ClientToServerMessage | null {
  try {
    const parsed = JSON.parse(data);
    return parsed as ClientToServerMessage;
  } catch (error) {
    // Ignore invalid JSON - don't crash
    return null;
  }
}

/**
 * Handle incoming message from a client
 */
function handleMessage(ws: WebSocket, message: ClientToServerMessage): void {
  const conn = connections.get(ws);
  if (!conn) {
    return; // Connection not tracked
  }

  // Require hello message first before processing other messages
  if (!conn.authenticated && message.type !== "hello") {
    return; // Ignore messages until hello is received
  }

  switch (message.type) {
    case "hello": {
      // Store session info and authenticate connection
      const helloMsg = message as HelloMessage;
      if (!helloMsg.userId || !helloMsg.deviceId) {
        return; // Invalid hello message
      }

      conn.userId = helloMsg.userId;
      conn.deviceId = helloMsg.deviceId;
      conn.authenticated = true;

      // Store session in presence store
      upsertSession(helloMsg.userId, helloMsg.deviceId);

      // Send initial presence snapshot
      const snapshot = {
        type: "presenceSnapshot" as const,
        users: getAllUserViews(),
      };
      sendMessage(ws, snapshot);
      break;
    }

    case "heartbeat": {
      // Update lastHeartbeat for this device
      if (conn.authenticated) {
        heartbeat(conn.userId, conn.deviceId);
      }
      break;
    }

    case "setIdle": {
      // Update idle state for this device
      const setIdleMsg = message as SetIdleMessage;
      if (conn.authenticated) {
        setIdle(conn.userId, conn.deviceId, setIdleMsg.idle);
      }
      break;
    }

    case "typing": {
      // Set typing TTL for this device
      const typingMsg = message as TypingMessage;
      if (conn.authenticated) {
        setTyping(conn.userId, conn.deviceId, typingMsg.isTyping);
      }
      break;
    }

    case "activity": {
      // User interacted: clear idle and refresh heartbeat
      if (conn.authenticated) {
        setIdle(conn.userId, conn.deviceId, false);
        heartbeat(conn.userId, conn.deviceId);
      }
      break;
    }
  }
}

/**
 * Cleanup tick: recompute user views and broadcast changes
 * Runs every 2 seconds
 */
function cleanupTick(): void {
  // Recompute all user views
  const currentViews = getAllUserViews();
  const currentViewsMap = new Map(
    currentViews.map((view) => [view.userId, view])
  );

  // Find users whose view changed
  for (const view of currentViews) {
    const previous = previousUserViews.get(view.userId);

    // Check if view changed (compare all fields)
    const changed =
      !previous ||
      previous.status !== view.status ||
      previous.typing !== view.typing ||
      previous.devices !== view.devices ||
      previous.lastSeen !== view.lastSeen;

    if (changed) {
      // Broadcast update for this user
      broadcast({
        type: "presenceUpdate",
        user: view,
      });
    }
  }

  // Update previous views for next tick
  previousUserViews = currentViewsMap;
}

// WebSocket connection handler
wss.on("connection", (ws: WebSocket) => {
  // Initialize connection info (not authenticated yet)
  connections.set(ws, {
    userId: "",
    deviceId: "",
    authenticated: false,
  });

  // Handle incoming messages
  ws.on("message", (data: Buffer) => {
    // Safely parse JSON - ignore invalid messages
    const messageStr = data.toString();
    const message = parseMessage(messageStr);

    if (message) {
      handleMessage(ws, message);
    }
    // If message is null, it was invalid JSON - silently ignore
  });

  // Handle connection close
  ws.on("close", () => {
    const conn = connections.get(ws);
    if (conn && conn.authenticated) {
      // Remove device session
      removeSession(conn.userId, conn.deviceId);

      // Recompute view for this user (may have gone offline)
      const updatedView = computeUserView(conn.userId);

      // Broadcast update
      broadcast({
        type: "presenceUpdate",
        user: updatedView,
      });
    }

    // Remove connection tracking
    connections.delete(ws);
  });

  // Handle errors (prevent crashes)
  ws.on("error", (error) => {
    console.error("WebSocket error:", error);
  });
});

// Start cleanup tick every 2 seconds
setInterval(cleanupTick, 2000);

// Start HTTP server
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  console.log(`WebSocket server ready for connections`);
  console.log(`Serving static files from: ${webDir}`);
  console.log(`Open http://localhost:${PORT} in your browser`);
});

