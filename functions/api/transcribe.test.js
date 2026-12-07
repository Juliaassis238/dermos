import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "./transcribe.js";

const PATIENT_ID = "00000000-0000-4000-8000-000000000001";
const PROFESSIONAL_ID = "00000000-0000-4000-8000-000000000002";
const ORIGIN = "https://dermos.pages.dev";
const TERMS_VERSION = "dermos-audio-consent-2026-12-07-v2-groq";
const makeRequest = form =>
  new Request(`${ORIGIN}/api/transcribe`, {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      Authorization: "Bearer synthetic-token",
      "X-Audio-Consent": "granted",
    },
    body: form,
  });
const makeForm = (size = 24) => {
  const form = new FormData();
  form.append("patient_id", PATIENT_ID);
  form.append(
    "audio",
    new Blob([new Uint8Array(size)], { type: "audio/webm" }),
    "synthetic.webm"
  );
  return form;
};
const mockIdentity = role =>
  vi.fn(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user"))
      return new Response(JSON.stringify({ id: PROFESSIONAL_ID }), {
        status: 200,
      });
    if (url.includes("/rest/v1/profiles?"))
      return new Response(JSON.stringify([{ role, active: true }]), {
        status: 200,
      });
    if (url.endsWith("/rest/v1/consultation_audio_consents"))
      return new Response(null, { status: 201 });
    throw new Error(`Unexpected test fetch: ${url} ${init?.method || "GET"}`);
  });

const syntheticDraft = {
  queixa_principal: "",
  historia: "",
  habitos_e_rotina: "",
  exame_dermatologico: "",
  dermatoscopia: "",
  hipoteses_mencionadas: "",
  conduta_mencionada: "",
  medicamentos_mencionados: "",
  alergias_mencionadas: "",
  revisao_medica: "Rascunho preparado para revisão médica.",
};

afterEach(() => vi.unstubAllGlobals());

describe("Pages Function /api/transcribe", () => {
  it("preserva o fluxo Cloudflare para áudio curto e registra consentimento sintético", async () => {
    const consentPayloads = [];
    const fetchMock = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user"))
        return new Response(JSON.stringify({ id: PROFESSIONAL_ID }), {
          status: 200,
        });
      if (url.includes("/rest/v1/profiles?"))
        return new Response(JSON.stringify([{ role: "doctor", active: true }]), {
          status: 200,
        });
      if (url.endsWith("/rest/v1/consultation_audio_consents")) {
        consentPayloads.push(JSON.parse(init.body));
        return new Response(null, { status: 201 });
      }
      throw new Error(`Unexpected test fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const run = vi.fn(async model =>
      model === "@cf/openai/whisper"
        ? { text: "Transcrição sintética para teste." }
        : { response: JSON.stringify(syntheticDraft) }
    );

    const response = await onRequestPost({
      request: makeRequest(makeForm()),
      env: { AI: { run } },
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.audio_stored).toBe(false);
    expect(result.transcript).toBe("Transcrição sintética para teste.");
    expect(result.draft.habitos_e_rotina).toBe("");
    expect(consentPayloads).toHaveLength(1);
    expect(consentPayloads[0]).toMatchObject({
      patient_id: PATIENT_ID,
      professional_id: PROFESSIONAL_ID,
      terms_version: TERMS_VERSION,
    });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each(["GROQ-API-KEY", "GROQ_API_KEY"])(
    "envia arquivo sintético maior que 4 MiB à Groq usando %s e exige JSON estruturado",
    async bindingName => {
    const consentPayloads = [];
    const transcriptionCalls = [];
    const organizationCalls = [];
    const fetchMock = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user"))
        return new Response(JSON.stringify({ id: PROFESSIONAL_ID }), {
          status: 200,
        });
      if (url.includes("/rest/v1/profiles?"))
        return new Response(JSON.stringify([{ role: "doctor", active: true }]), {
          status: 200,
        });
      if (url.endsWith("/rest/v1/consultation_audio_consents")) {
        consentPayloads.push(JSON.parse(init.body));
        return new Response(null, { status: 201 });
      }
      if (url.endsWith("/audio/transcriptions")) {
        transcriptionCalls.push({
          auth: init.headers.Authorization,
          model: init.body.get("model"),
          language: init.body.get("language"),
          fileBytes: init.body.get("file").size,
        });
        return new Response(
          JSON.stringify({ text: "Transcrição sintética da consulta longa." }),
          { status: 200 }
        );
      }
      if (url.endsWith("/chat/completions")) {
        const request = JSON.parse(init.body);
        organizationCalls.push(request);
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(syntheticDraft) } }],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected test fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await onRequestPost({
      request: makeRequest(makeForm(4 * 1024 * 1024 + 1024)),
      env: { [bindingName]: "synthetic-key" },
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.transcript).toBe("Transcrição sintética da consulta longa.");
    expect(result.must_review).toBe(true);
    expect(result.audio_stored).toBe(false);
    expect(consentPayloads[0].terms_version).toBe(TERMS_VERSION);
    expect(transcriptionCalls).toEqual([
      {
        auth: "Bearer synthetic-key",
        model: "whisper-large-v3-turbo",
        language: "pt",
        fileBytes: 4 * 1024 * 1024 + 1024,
      },
    ]);
    expect(organizationCalls).toHaveLength(1);
    expect(organizationCalls[0].model).toBe("openai/gpt-oss-20b");
    expect(organizationCalls[0].response_format.json_schema.strict).toBe(true);
    expect(organizationCalls[0].response_format.json_schema.schema.required).toContain(
      "habitos_e_rotina"
    );
    }
  );

  it("informa que a chave Groq é necessária para arquivo grande, sem chamar modelos", async () => {
    const fetchMock = mockIdentity("doctor");
    vi.stubGlobal("fetch", fetchMock);
    const run = vi.fn();

    const response = await onRequestPost({
      request: makeRequest(makeForm(4 * 1024 * 1024 + 1)),
      env: { AI: { run } },
    });
    const result = await response.json();

    expect(response.status).toBe(503);
    expect(result.error).toMatch(/configure a chave da API Groq/i);
    expect(run).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("nega perfil reception sem registrar consentimento nem chamar modelos", async () => {
    vi.stubGlobal("fetch", mockIdentity("reception"));
    const run = vi.fn();

    const response = await onRequestPost({
      request: makeRequest(makeForm()),
      env: { AI: { run } },
    });

    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
