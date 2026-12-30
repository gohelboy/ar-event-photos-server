import os from "node:os";

export function listLanUrls(port, https) {
  const urls = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== "IPv4" || address.internal) continue;
      if (address.address.startsWith("169.254.")) continue;
      urls.push({
        name,
        url: `${https ? "https" : "http"}://${address.address}:${port}`,
        wifi: /wi-?fi/i.test(name),
      });
    }
  }

  return urls
    .sort((left, right) => Number(right.wifi) - Number(left.wifi))
    .map((entry) => entry.url);
}
