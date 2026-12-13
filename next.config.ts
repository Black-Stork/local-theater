import type { NextConfig } from "next";
import os from "node:os";
import path from "node:path";

/** Hostnames the phone/LAN can use to load `/_next` JS in `next dev`. */
function lanDevOrigins() {
  const hosts = new Set(["localhost", "127.0.0.1", "0.0.0.0"]);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        hosts.add(net.address);
      }
    }
  }
  // Keep last-known LAN addresses so a brief DHCP change mid-session still works
  // until the next `next.config` reload / server restart.
  for (const ip of ["10.0.0.18", "10.0.0.19", "10.0.0.20"]) {
    hosts.add(ip);
  }
  return [...hosts];
}

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "webtorrent",
    "parse-torrent",
    "node-cron",
    "uuid",
  ],
  allowedDevOrigins: lanDevOrigins(),
  // DevTools badge can sit under content and steal taps on phones hitting :7887.
  devIndicators: false,
  turbopack: {
    root: path.join(__dirname),
  },
};

export default nextConfig;
