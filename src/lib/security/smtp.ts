import { resolvePublicIPv4, validatePublicUrl } from "./public-url";

// On any deployment, configure exact SMTP hosts explicitly before email can be sent.
export function validateSmtpEndpoint(host: string, port: number, allowed = process.env.HR_SMTP_ALLOWED_HOSTS ?? "") {
  const hostname = host.trim().toLowerCase();
  const entries = allowed.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!entries.includes(hostname) || !/^[a-z0-9.-]+$/.test(hostname) || ![465, 587].includes(port)) {
    throw new Error("SMTP is disabled unless HR_SMTP_ALLOWED_HOSTS explicitly permits the host and port is 465 or 587.");
  }
  return validatePublicUrl(`https://${hostname}`);
}

export async function smtpConnection(host: string, port: number, secure?: boolean) {
  const url = validateSmtpEndpoint(host, port);
  if (secure !== undefined && secure !== (port === 465)) throw new Error("Use implicit TLS on 465 or STARTTLS on 587.");
  const address = await resolvePublicIPv4(url);
  return { host: address, port, secure: port === 465, requireTLS: port === 587,
    tls: { servername: url.hostname, rejectUnauthorized: true }, connectionTimeout: 10_000,
    greetingTimeout: 10_000, socketTimeout: 15_000 };
}
