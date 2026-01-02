// WebSocket message types for Presence system

// Presence user view sent to clients
export interface PresenceUserView {
  userId: string;
  status: "online" | "idle" | "offline";
  typing: boolean;
  devices: number; // number of active devices for this user
  lastSeen: number; // timestamp
}

// Client → Server messages
export interface HelloMessage {
  type: "hello";
  userId: string;
  deviceId: string;
}

export interface HeartbeatMessage {
  type: "heartbeat";
}

export interface ActivityMessage {
  type: "activity"; // user interacted; clears idle status
}

export interface SetIdleMessage {
  type: "setIdle";
  idle: boolean;
}

export interface TypingMessage {
  type: "typing";
  isTyping: boolean; // server uses TTL for typing state
}

// Server → Client messages
export interface PresenceSnapshotMessage {
  type: "presenceSnapshot";
  users: PresenceUserView[];
}

export interface PresenceUpdateMessage {
  type: "presenceUpdate";
  user: PresenceUserView;
}

// Union types for message handling
export type ClientToServerMessage =
  | HelloMessage
  | HeartbeatMessage
  | ActivityMessage
  | SetIdleMessage
  | TypingMessage;

export type ServerToClientMessage =
  | PresenceSnapshotMessage
  | PresenceUpdateMessage;

