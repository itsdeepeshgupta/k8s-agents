"use client";

import { useEffect, useRef, useState } from "react";
import type { LiveEvent, Severity, IncidentStatus } from "./api";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8000/ws/events";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

export interface WsEventMessage {
  type: "event";
  data: LiveEvent;
}

/** The real backend's NOTIFY payload is a lean subset of the full incident
 * shape (see services/api_gateway/db/schema.sql's notify_incident) — no
 * AI/business fields, since those don't exist in Phase 0's database yet. */
export interface WsIncidentPayload {
  id: string;
  cluster_id: string;
  incident_type: string;
  severity: Severity;
  resource_kind: string;
  resource_name: string;
  resource_namespace: string | null;
  status: IncidentStatus;
  title: string;
  detected_at: string;
  resolved_at: string | null;
}

export interface WsIncidentMessage {
  type: "incident";
  data: WsIncidentPayload;
}

export type WsMessage = WsEventMessage | WsIncidentMessage;

/** Connects to the API Gateway's /ws/events, reconnecting with exponential
 * backoff on drop. Push-only channel — see services/api_gateway/README.md's
 * "How the WebSocket actually works" for what's on the other end. If the
 * backend isn't running, this just stays "Disconnected" and retries forever
 * — the rest of the dashboard runs fine on mock data regardless. */
export function useWebSocket(onMessage: (message: WsMessage) => void): { connected: boolean } {
  const [connected, setConnected] = useState(false);

  // A ref, not a dependency: the caller's callback identity can change every
  // render, and we don't want that to tear down and reopen the connection.
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let backoff = INITIAL_BACKOFF_MS;

    function connect() {
      socket = new WebSocket(WS_URL);

      socket.onopen = () => {
        backoff = INITIAL_BACKOFF_MS;
        setConnected(true);
      };

      socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const message = JSON.parse(event.data) as WsMessage;
          onMessageRef.current(message);
        } catch {
          // Malformed frame — ignore it rather than crash the dashboard.
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (stopped) return;
        reconnectTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      };

      socket.onerror = () => {
        socket?.close();
      };
    }

    connect();

    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  return { connected };
}
