// Windows drive and UNC paths allow either separator. POSIX names can contain a literal backslash.
export function markPathKey(path: string): string {
  if (!path) return "";
  const windows = /^(?:[a-z]:|[\\/]{2})/i.test(path);
  const uniform = windows ? path.replace(/\\/g, "/") : path;
  const unc = uniform.startsWith("//");
  const segments = uniform.split("/").filter(Boolean);
  const prefix = unc ? "//" : uniform.startsWith("/") ? "/" : "";
  const key = prefix + segments.join("/");
  return windows ? key.toLowerCase() : key;
}
