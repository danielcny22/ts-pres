// Presence store: tracks device sessions and computes user presence views

import type { PresenceUserView } from "./types.js";

// Device session tracking
interface DeviceSession {
  userId: string;
  deviceId: string;
  lastHeartbeat: number; // timestamp
  idle: boolean;
  typingUntil: number; // timestamp; 0 if not typing
}

// Store sessions by composite key: userId:deviceId
const sessions = new Map<string, DeviceSession>();

// Constants
const HEARTBEAT_TIMEOUT_MS = 15000; // device considered online if within this window
const TYPING_TTL_MS = 3000; // typing state expires after 3 seconds

/**
 * Get current timestamp in milliseconds
 */
function now(): number {
  return Date.now();
}

/**
 * Get session key from userId and deviceId
 */
function getSessionKey(userId: string, deviceId: string): string {
  return `${userId}:${deviceId}`;
}

/**
 * Check if a device is currently online (within heartbeat timeout)
 */
function isDeviceOnline(session: DeviceSession): boolean {
  return now() - session.lastHeartbeat <= HEARTBEAT_TIMEOUT_MS;
}

/**
 * Create or update a device session
 */
export function upsertSession(userId: string, deviceId: string): void {
  const key = getSessionKey(userId, deviceId);
  const existing = sessions.get(key);

  if (existing) {
    // Update heartbeat on existing session
    existing.lastHeartbeat = now();
  } else {
    // Create new session
    sessions.set(key, {
      userId,
      deviceId,
      lastHeartbeat: now(),
      idle: false,
      typingUntil: 0,
    });
  }
}

/**
 * Update heartbeat timestamp for a device session
 */
export function heartbeat(userId: string, deviceId: string): void {
  const key = getSessionKey(userId, deviceId);
  const session = sessions.get(key);

  if (session) {
    session.lastHeartbeat = now();
  }
}

/**
 * Set idle state for a device session
 */
export function setIdle(userId: string, deviceId: string, idle: boolean): void {
  const key = getSessionKey(userId, deviceId);
  const session = sessions.get(key);

  if (session) {
    session.idle = idle;
  }
}

/**
 * Set typing state for a device session
 * Sets typingUntil to now+3000ms if typing, else 0
 */
export function setTyping(
  userId: string,
  deviceId: string,
  isTyping: boolean
): void {
  const key = getSessionKey(userId, deviceId);
  const session = sessions.get(key);

  if (session) {
    session.typingUntil = isTyping ? now() + TYPING_TTL_MS : 0;
  }
}

/**
 * Remove a device session
 */
export function removeSession(userId: string, deviceId: string): void {
  const key = getSessionKey(userId, deviceId);
  sessions.delete(key);
}

/**
 * Get all sessions for a specific user
 */
function getUserSessions(userId: string): DeviceSession[] {
  return Array.from(sessions.values()).filter(
    (session) => session.userId === userId
  );
}

/**
 * Compute presence view for a specific user
 */
export function computeUserView(userId: string): PresenceUserView {
  const userSessions = getUserSessions(userId);
  const nowTime = now();

  // Filter to online devices only
  const onlineDevices = userSessions.filter(isDeviceOnline);

  // Determine status:
  // - offline if no online devices
  // - idle if online devices exist AND all online devices are idle
  // - online otherwise
  let status: "online" | "idle" | "offline";
  if (onlineDevices.length === 0) {
    status = "offline";
  } else if (onlineDevices.every((device) => device.idle)) {
    status = "idle";
  } else {
    status = "online";
  }

  // Typing: true if any online device has typingUntil > now
  const typing = onlineDevices.some(
    (device) => device.typingUntil > nowTime
  );

  // Count active devices
  const devices = onlineDevices.length;

  // Get most recent lastSeen from all devices (online or offline)
  const lastSeen =
    userSessions.length > 0
      ? Math.max(...userSessions.map((s) => s.lastHeartbeat))
      : 0;

  return {
    userId,
    status,
    typing,
    devices,
    lastSeen,
  };
}

/**
 * Get presence views for all users
 */
export function getAllUserViews(): PresenceUserView[] {
  // Get unique user IDs
  const userIds = new Set<string>();
  for (const session of sessions.values()) {
    userIds.add(session.userId);
  }

  // Compute view for each user
  return Array.from(userIds).map(computeUserView);
}

