import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "./transcribe.js";

const PATIENT_ID = "00000000-0000-4000-8000-000000000001";
const PROFESSIONAL_ID = "00000000-0000-4000-8000-000000000002";
const ORIGIN = "https://dermos.pages.dev";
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

afterEach(() => vi.unstubAllGlobals());

describe("Pages Function /api/transcribe", () => {
  it("registra consentimento vinculado à paciente e organiza somente dados sintéticos", async () => {
    const consentPayloads = [];
    const fetchMock = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user"))
        return new Response(JSON.stringify({ id: PROFESSIONAL_ID }), {
          status: 200,
        });
      if (url.includes("/rest/v1/profiles?"))
        return new Response(
          JSON.stringify([{ role: "doctor", active: true }]),
          {
            status: 200,
          }
        );
      if (url.endsWith("/rest/v1/consultation_audio_consents")) {
        consentPayloads.push(JSON.parse(init.body));
        return new Response(null, { status: 201 });
      }
      throw new Error(`Unexpected test fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const draft = {
      queixa_principal: "",
      historia: "",
      habitos_e_rotina: "",
      exame_dermatologico: "",
      dermatoscopia: "",
      hipoteses_mencionadas: "",
      conduta_mencionada: "",
      medicamentos_mencionados: "",
      alergias_mencionadas: "",
      revisao_medica: "Rascunho para revisão médica.",
    };
    const run = vi.fn(async model =>
      model === "@cf/openai/whisper"
        ? { text: "Transcrição sintética para teste." }
        : { response: JSON.stringify(draft) }
    );
    const form = new FormData();
    form.append("patient_id", PATIENT_ID);
    form.append(
      "audio",
      new Blob(["synthetic-audio-bytes"], { type: "audio/webm" }),
      "synthetic.webm"
    );

    const response = await onRequestPost({
      request: makeRequest(form),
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
      terms_version: "dermos-audio-consent-2026-12-07-v1",
    });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("nega perfil reception sem registrar consentimento nem chamar modelos", async () => {
    vi.stubGlobal("fetch", mockIdentity("reception"));
    const run = vi.fn();
    const form = new FormData();
    form.append("patient_id", PATIENT_ID);
    form.append(
      "audio",
      new Blob(["synthetic-audio-bytes"], { type: "audio/webm" }),
      "synthetic.webm"
    );

    const response = await onRequestPost({
      request: makeRequest(form),
      env: { AI: { run } },
    });

    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
