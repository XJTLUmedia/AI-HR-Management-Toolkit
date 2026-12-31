import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicIPv4, validatePublicUrl, resolvePublicIPv4, fetchPublicHtml } from "../src/lib/security/public-url";
import { validateSmtpEndpoint } from "../src/lib/security/smtp";
import { escapeEmailHtml } from "../src/lib/security/email-html";

test("private and special-use IPv4 rejected", () => {
  for (const ip of ["0.0.0.0","10.0.0.1","127.0.0.1","169.254.169.254","172.16.1.1","192.168.0.1","100.64.0.1","198.18.0.1","192.0.2.1","198.51.100.1","203.0.113.1","224.0.0.1","255.255.255.255","::1","::ffff:127.0.0.1"]) assert.equal(isPublicIPv4(ip),false,ip);
  assert.equal(isPublicIPv4("8.8.8.8"),true);
});
test("invalid URLs blocked before networking", async () => {
  for (const u of ["file:///etc/passwd","http://127.0.0.1","http://2130706433","http://[::1]","http://localhost","http://169.254.169.254","https://user:pass@example.com","https://example.com:8080"]) {
    assert.throws(()=>validatePublicUrl(u),u);
    await assert.rejects(fetchPublicHtml(u));
  }
});
test("public DNS must return only public addresses; pin selected result", async () => {
  const u=validatePublicUrl("https://example.com");
  await assert.rejects(resolvePublicIPv4(u,async()=>[{address:"8.8.8.8",family:4},{address:"127.0.0.1",family:4}]));
  await assert.rejects(resolvePublicIPv4(u,async()=>[]));
  await assert.rejects(resolvePublicIPv4(u,async()=>[{address:"::1",family:6}]));
  assert.equal(await resolvePublicIPv4(u,async()=>[{address:"8.8.8.8",family:4}]),"8.8.8.8");
});
test("a redirect target is validated as a fresh URL", ()=>{
  const start=validatePublicUrl("https://example.com");
  assert.throws(()=>validatePublicUrl(new URL("http://127.0.0.1/secret",start).href));
  assert.equal(validatePublicUrl(new URL("/profile",start).href).hostname,"example.com");
});
test("SMTP disabled by default, exact approved host and TLS port only",()=>{
  for (const [h,p,allow] of [["smtp.example.com",587,""],["smtp.example.com.attacker.example",587,"smtp.example.com"],["smtp.example.com",25,"smtp.example.com"],["127.0.0.1",587,"127.0.0.1"]] as const)
    assert.throws(()=>validateSmtpEndpoint(h,p,allow));
  assert.equal(validateSmtpEndpoint("SMTP.EXAMPLE.COM",587,"smtp.example.com").hostname,"smtp.example.com");
});
test("email template treats candidate input as text, not markup",()=>{
  assert.equal(escapeEmailHtml('<img src=x onerror="x">&\''),'&lt;img src=x onerror=&quot;x&quot;&gt;&amp;&#39;');
});
