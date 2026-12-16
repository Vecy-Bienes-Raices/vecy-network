import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  normalizeSessionWritePayload,
  purgeZombieEmptySessionFiles,
  sanitizeSessionRecordOnRead,
} from "../_core/whatsapp-match";

describe("v34.88 — Erradicación de archivos de sesión Signal zombi (31B) que bloqueaban descifrado y reacciones", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (_) {}
    }
  });

  it("1. sanitizeSessionRecordOnRead retorna null ante registro zombi {_sessions: {}} (caso Marcela 225309773279462.0) y conserva sesión abierta válida", () => {
    const now = Date.now();
    const zombieRecord = { _sessions: {}, version: "v1" };
    expect(sanitizeSessionRecordOnRead(zombieRecord, now)).toBeNull();

    const validOpenRecord = {
      _sessions: {
        baseKey123: {
          registrationId: 123456,
          indexInfo: { closed: -1, created: now - 60_000, used: now - 30_000 },
        },
      },
      version: "v1",
    };
    expect(sanitizeSessionRecordOnRead(validOpenRecord, now)).toEqual(validOpenRecord);
  });

  it("2. normalizeSessionWritePayload convierte registros sin sesión abierta en null para borrar en disco sin tocar sesiones válidas ni sender-key", () => {
    const validOpen = {
      _sessions: {
        k1: { registrationId: 654321, indexInfo: { closed: -1, created: 1000, used: 1000 } },
      },
      version: "v1",
    };
    const zombie = { _sessions: {}, version: "v1" };

    const normalized = normalizeSessionWritePayload({
      session: {
        "225309773279462.0": zombie,
        "573001112233.0": validOpen,
      },
      "sender-key": {
        "120363260108880069@g.us--123--0": Buffer.from("{}"),
      },
    });

    expect(normalized.session["225309773279462.0"]).toBeNull();
    expect(normalized.session["573001112233.0"]).toEqual(validOpen);
    expect(normalized["sender-key"]["120363260108880069@g.us--123--0"]).toBeDefined();
  });

  it("3. purgeZombieEmptySessionFiles elimina session-*.json zombis y deja intactos creds.json, sender-key y sesiones abiertas", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vecy-zombie-test-"));
    tempDirs.push(tmpDir);

    const zombieFile = path.join(tmpDir, "session-225309773279462.0.json");
    const closedOnlyFile = path.join(tmpDir, "session-999888777.0.json");
    const validFile = path.join(tmpDir, "session-573001112233.0.json");
    const credsFile = path.join(tmpDir, "creds.json");
    const senderKeyFile = path.join(tmpDir, "sender-key-120363260108880069@g.us--123--0.json");

    fs.writeFileSync(zombieFile, JSON.stringify({ _sessions: {}, version: "v1" }));
    fs.writeFileSync(
      closedOnlyFile,
      JSON.stringify({ _sessions: { oldKey: { indexInfo: { closed: 1700000000000 } } }, version: "v1" }),
    );
    fs.writeFileSync(
      validFile,
      JSON.stringify({
        _sessions: { activeKey: { registrationId: 778899, indexInfo: { closed: -1, created: Date.now() } } },
        version: "v1",
      }),
    );
    fs.writeFileSync(credsFile, JSON.stringify({ noiseKey: {} }));
    fs.writeFileSync(senderKeyFile, JSON.stringify({}));

    const removed = purgeZombieEmptySessionFiles(tmpDir);
    expect(removed).toBe(2);
    expect(fs.existsSync(zombieFile)).toBe(false);
    expect(fs.existsSync(closedOnlyFile)).toBe(false);
    expect(fs.existsSync(validFile)).toBe(true);
    expect(fs.existsSync(credsFile)).toBe(true);
    expect(fs.existsSync(senderKeyFile)).toBe(true);
  });

  it("4. sanitizeSessionRecordOnRead purga sesiones cuya única entrada abierta tiene pendingPreKey vencido (>10 min)", () => {
    const now = Date.now();
    const stalePreKeyRecord = {
      _sessions: {
        pendingKey: {
          registrationId: 112233,
          pendingPreKey: { preKeyId: 12 },
          indexInfo: { closed: -1, created: now - 15 * 60 * 1000, used: now - 15 * 60 * 1000 },
        },
      },
      version: "v1",
    };

    expect(sanitizeSessionRecordOnRead(stalePreKeyRecord, now)).toBeNull();
  });
});
