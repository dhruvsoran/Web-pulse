import { send } from './_lib.js';
// Tiny response used for once-a-second round-trip probes.
export default function handler(req, res) {
  send(res, 200, { ok: 1, t: Date.now() });
}
