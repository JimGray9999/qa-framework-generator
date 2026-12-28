// Errors can carry a visitor's API key: a provider may repeat it in its reply, a failed request object holds
// its headers, and node's JSON errors quote the text they choke on. On a public site only the kind of error
// and where it happened are logged, never its message. Filtering out key-like text instead would miss some.
import { isHosted } from "./hosted.js";

export function describeError(error) {
  const field = (v) => (/^[\w.-]{1,60}$/.test(String(v ?? "")) ? String(v) : "");
  const status = field(error?.status ?? error?.statusCode);
  const code = field(error?.code ?? error?.cause?.code);
  const frames = String(error?.stack ?? "").split("\n").filter((line) => /^\s+at .*:\d+:\d+\)?$/.test(line)).slice(0, 6);
  return [[field(error?.name) || "Error", status && `status=${status}`, code && `code=${code}`].filter(Boolean).join(" "), ...frames].join("\n");
}

export function logError(label, error) {
  if (isHosted()) console.error("%s %s", label, describeError(error));
  else console.error(label, error);
}
