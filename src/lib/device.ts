/** A short, readable device name from the browser's user agent, for example "Chrome on Windows". */
export function deviceName(userAgent: string | null) {
  const agent = userAgent ?? "";
  const browser = /Edg(A|iOS)?\//.test(agent) ? "Edge"
    : /OPR\/|Opera/.test(agent) ? "Opera"
    : /SamsungBrowser\//.test(agent) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(agent) ? "Firefox"
    : /Chrome\/|CriOS\//.test(agent) ? "Chrome"
    : /Safari\//.test(agent) ? "Safari"
    : "Browser";
  const system = /iPhone/.test(agent) ? "iPhone"
    : /iPad/.test(agent) ? "iPad"
    : /Android/.test(agent) ? (/Mobile/.test(agent) ? "Android phone" : "Android tablet")
    : /Windows/.test(agent) ? "Windows"
    : /Mac OS X|Macintosh/.test(agent) ? "Mac"
    : /CrOS/.test(agent) ? "Chromebook"
    : /Linux/.test(agent) ? "Linux"
    : "unknown device";
  return `${browser} on ${system}`;
}
