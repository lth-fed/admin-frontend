/**
 * Server-clock offset measured through `/v1/time`, so admin time math (e.g. whether a ticket's
 * release moment has passed) agrees with the backend instead of the admin's device clock.
 */

import { api } from '$lib/api/client';

const OFFSET_KEY = 'fed-admin:server-clock-offset-ms';

let offsetMs = readOffset();

function readOffset(): number {
	try {
		const stored = Number(localStorage.getItem(OFFSET_KEY));
		return Number.isFinite(stored) ? stored : 0;
	} catch {
		return 0;
	}
}

/** Record a `/v1/time` response using half the round trip as estimated latency. */
export function noteServerTime(
	serverUtc: string,
	requestStarted: number,
	requestEnded: number
): void {
	const serverTime = Date.parse(serverUtc);
	if (Number.isNaN(serverTime)) return;
	offsetMs = serverTime - (requestStarted + requestEnded) / 2;
	try {
		localStorage.setItem(OFFSET_KEY, String(offsetMs));
	} catch {
		// Storage may be blocked; the in-memory measurement still applies.
	}
}

/** Best estimate of the backend's current time. */
export function serverNow(): Date {
	return new Date(Date.now() + offsetMs);
}

/** Refreshes the offset from the backend; failures keep the previous estimate. */
export async function syncServerClock(): Promise<void> {
	const started = Date.now();
	const { data, response } = await api.GET('/v1/time', {});
	const ended = Date.now();
	if (response.ok && data) noteServerTime(data.utc, started, ended);
}
