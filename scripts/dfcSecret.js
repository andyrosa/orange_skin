// Reads a secret stored under the Digital Forces secret rule.
// Each secret is a file %LOCALAPPDATA%\dfc\secrets\NAME.dpapi, encrypted with DPAPI for the
// current Windows user and with the computer's salt file %LOCALAPPDATA%\dfc\secrets\salt
// as the optional entropy. The rule and its rationale are in agent_instructions
// (coding-standards.instructions.md, section "Secrets").
// Node.js has no DPAPI binding, so a Windows PowerShell child process decrypts the file
// and returns the secret through its standard output pipe. The script goes in as
// -EncodedCommand so that no shell parses it, and the secret name goes in through the
// script text after a pattern check.
const { execFileSync } = require("node:child_process");

const KEY_NAME_PATTERN = /^[A-Z0-9_]+$/;

function readSecret(name) {
  if (!KEY_NAME_PATTERN.test(name)) {
    throw new Error(`Secret name ${name} does not match ${KEY_NAME_PATTERN}.`);
  }
  // The try/catch writes the error as plain text, and $ProgressPreference suppresses
  // the "Preparing modules for first use" record, because -EncodedCommand sends both
  // to standard error as CLIXML.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "try {",
    "Add-Type -AssemblyName System.Security",
    "$keyDirectory = Join-Path $env:LOCALAPPDATA 'dfc\\secrets'",
    `$keyPath = Join-Path $keyDirectory '${name}.dpapi'`,
    "if (-not (Test-Path -LiteralPath $keyPath)) { throw \"Secret file $keyPath does not exist; save the secret " + name + " on this computer first.\" }",
    "$salt = [IO.File]::ReadAllBytes((Join-Path $keyDirectory 'salt'))",
    "$plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyPath), $salt, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Text.Encoding]::UTF8.GetString($plain))",
    "} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
  ].join("\n");
  const encodedCommand = Buffer.from(script, "utf16le").toString("base64");
  try {
    return execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodedCommand],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
  } catch (error) {
    throw new Error(`Reading secret ${name} failed: ${String(error.stderr ?? error.message).trim()}`);
  }
}

module.exports = { readSecret };
