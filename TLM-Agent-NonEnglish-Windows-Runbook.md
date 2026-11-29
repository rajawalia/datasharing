# Runbook: TLM Agent install/runtime failures on non-English (non-US locale) Windows

Source: TLMINT-435 comments (Rajesh Singapori, Jul 15 2026; Jason Poggenpoel, Sep 30 2026; Jason Park, Nov 12 2026) and #product-dc1-tlm thread of Nov 29 2026.

**Status: unofficial workaround.** Non-US system locales are not a supported or qualified configuration for the TLM Agent. Raj validated this only on a Spanish Windows Server 2022 test box. Still unverified: SNI automation, Agent upgrade behaviour, and AWR flows. Confirm with the TLM Agent team before giving this to a customer as anything beyond best-effort.

## 1. Symptoms

- Agent install fails with a permissions error, while the Sensor installs fine on the same image.
- Agents show "Communications error" in TLM (e.g. 117 of 123 agents on Spanish-locale servers).
- `agent.log` contains:
  - `CertificateStorePath is empty, using default: C:\Digicert\Certificates`
  - `Failed to secure Windows directory permissions... Administrators: No se efectuó ninguna asignación`
  - `Failed to create directory: C:\Digicert\Certificates\<timestamp>: Access is denied`
- icacls error 1332 (no mapping between account names and SIDs).
- IIS SNI binding fails (e.g. error 1312 on Korean locale: `Error calling bindCertToSniBinding`).

## 2. Root cause

The Agent sets permissions using English local group names (`Administrators`, `Users`). On a localized OS those names do not exist (Spanish: `Administradores`, `Usuarios`). The ACL step fails, so the Agent cannot create its certificate output folder.

Secondary issues seen on Spanish servers:

- Restrictive file-level ACLs on `agent.log`.
- An orphaned TPM `manager.exe` holding `127.0.0.1:58080`.

On Spanish Windows, `Program Files` is a symbolic link to the localized folder name, so the install path itself works.

Changing the system locale to en-US did not fix the install in Robert Millan's repro (Nov 29), and it can corrupt non-ASCII text on the system. Do not recommend it as a fix.

## 3. Procedure

Run everything from an **elevated PowerShell** on the affected server.

### 3.1 Fix the certificate output folder (the main fix)

Use well-known SIDs, which are independent of locale:

- `S-1-5-18` = LocalSystem
- `S-1-5-32-544` = built-in Administrators
- `S-1-5-32-545` = built-in Users

```powershell
$CertStorePath = "C:\Digicert\Certificates"

New-Item -Path $CertStorePath -ItemType Directory -Force | Out-Null
icacls $CertStorePath /inheritance:e
icacls $CertStorePath /grant '*S-1-5-18:(OI)(CI)(F)' /T /C
icacls $CertStorePath /grant '*S-1-5-32-544:(OI)(CI)(F)' /T /C
icacls $CertStorePath
```

### 3.2 Fix Agent and TPM log access (if logs are unreadable)

Adjust the root path if the Agent is installed elsewhere. `pso` is the support user in Raj's lab; replace it with the real support account.

```powershell
$AgentRoot = "C:\Program Files\DigiCert\TLM Agent"
$AgentLog  = "$AgentRoot\log"
$TpmRoot   = "$AgentRoot\tpm"
$TpmLogs   = "$TpmRoot\logs"

# Create a local group for log readers and add the support user
net localgroup "DigiCert Agent Log Readers" /add
net localgroup "DigiCert Agent Log Readers" pso /add

# Take ownership of the log folder
takeown /F "$AgentLog" /A /R /D S

# Grant access (use SIDs instead of localized group names)
icacls "$AgentLog" /inheritance:e
icacls "$AgentLog" /grant '*S-1-5-32-544:(OI)(CI)(F)' /T /C
icacls "$AgentLog" /grant '*S-1-5-18:(OI)(CI)(F)' /T /C
icacls "$AgentLog" /grant "${env:COMPUTERNAME}\pso:(OI)(CI)(F)" /T /C
icacls "$AgentLog" /grant "${env:COMPUTERNAME}\DigiCert Agent Log Readers:(OI)(CI)(RX)" /T /C
icacls "$AgentRoot" /grant "${env:COMPUTERNAME}\DigiCert Agent Log Readers:(RX)"

# TPM logs
icacls "$TpmLogs" /grant "${env:COMPUTERNAME}\DigiCert Agent Log Readers:(OI)(CI)(RX)" /T /C
icacls "$TpmRoot" /grant "${env:COMPUTERNAME}\DigiCert Agent Log Readers:(RX)"
```

Notes:

- Raj's original commands used `BUILTIN\Administradores` for the Administrators grant. The SID form above is the locale-safe equivalent; this substitution is my edit, not text from the ticket.
- Do **not** create a local group named `Users` on a Spanish OS. The built-in group is `BUILTIN\Usuarios` (S-1-5-32-545).
- The user added to the group must log off and on again before the new group shows in their token. Check with `whoami /groups`.

### 3.3 Clean restart of the Agent and TPM manager

```powershell
$ServiceDisplayName = "DigiCert ADM Agent Service"

Stop-Service $ServiceDisplayName -Force
Start-Sleep -Seconds 10

# Kill orphaned TPM processes
Get-Process manager, wrapper -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -like "$TpmRoot\*" } |
    Stop-Process -Force

# Ports should be free or only in TIME_WAIT
Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 58080,61613 -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, State, OwningProcess

Start-Service $ServiceDisplayName
Start-Sleep -Seconds 10
```

## 4. Verify

```powershell
Get-Service "DigiCert ADM Agent Service"

Get-Process | Where-Object { $_.ProcessName -match "adm_agent|manager|wrapper" } |
    Select-Object Id, ProcessName, Path

Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 58080,61613 -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, State, OwningProcess

Get-Content "$AgentLog\agent.log" -Tail 50 -Wait   # Ctrl+C to stop
```

Expected:

- `DigiCert ADM Agent Service` = Running
- `adm_agent.exe` listening on 127.0.0.1:61613
- `manager.exe` listening on 127.0.0.1:58080
- Log lines such as `Response Status: 200 OK`, `Starting to send heart-beats`, `Processing complete`, `Sending SUCCESS status`
- Agent leaves "Communications error" in TLM

## 5. Known gaps and escalation

- Not verified by Raj: SNI automation, Agent upgrade, AWR flows.
- Korean locale: SNI binding (`bindCertToSniBinding`, error 1312) still fails. Treat it as unsupported.
- Daniel Stroehmann (Aug 3) said a "simple workaround works every time" but never described it. Robert Millan asked for details on Nov 29; no reply seen. If it differs from the steps above, update this runbook.
- Long-term fix is a product change: use SIDs instead of English group names in the Agent's own permission setup. Track in TLMINT-435 (status Parked; Asif Karel noted that full non-US language support would be platform-wide).
- When escalating, attach `agent.log`, `tpm-wrapper.log`, the OS language and locale (`Get-WinSystemLocale`, `Get-Culture`), and the output of `icacls C:\Digicert\Certificates`.
