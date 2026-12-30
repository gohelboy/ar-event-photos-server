import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import selfsigned from "selfsigned";
import { CERT_DIR } from "./config.js";

function lanIps() {
  const ips = ["127.0.0.1"];
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== "IPv4" || address.internal) continue;
      if (address.address.startsWith("169.254.")) continue;
      ips.push(address.address);
    }
  }
  return [...new Set(ips)];
}

export function loadHttpsOptions() {
  mkdirSync(CERT_DIR, { recursive: true });
  const keyFile = path.join(CERT_DIR, "key.pem");
  const certFile = path.join(CERT_DIR, "cert.pem");
  if (existsSync(keyFile) && existsSync(certFile)) {
    return {
      key: readFileSync(keyFile),
      cert: readFileSync(certFile),
    };
  }

  const altNames = [
    { type: 2, value: "localhost" },
    ...lanIps().map((ip) => ({ type: 7, ip })),
  ];
  const pems = selfsigned.generate(
    [{ name: "commonName", value: "localhost" }],
    {
      days: 365,
      keySize: 2048,
      algorithm: "sha256",
      extensions: [{ name: "subjectAltName", altNames }],
    },
  );

  writeFileSync(keyFile, pems.private);
  writeFileSync(certFile, pems.cert);
  return { key: pems.private, cert: pems.cert };
}
