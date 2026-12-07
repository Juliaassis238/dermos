import { useMemo, useState, type FormEvent } from "react";

const SCALE_NAMES = [
  "EASI",
  "SCORAD",
  "DLQI",
  "SALT",
  "Sinclair",
  "PASI",
  "BSA",
  "IGA",
] as const;
export type ScaleName = (typeof SCALE_NAMES)[number];
type Option = { value: string; label: string };
type Field = {
  key: string;
  label: string;
  kind?: "select" | "number" | "text";
  options?: Option[];
  min?: number;
  max?: number;
  step?: number;
  required?: boolean;
};

const AREA_OPTIONS: Option[] = [
  { value: "0", label: "0 · 0%" },
  { value: "1", label: "1 · 1–9%" },
  { value: "2", label: "2 · 10–29%" },
  { value: "3", label: "3 · 30–49%" },
  { value: "4", label: "4 · 50–69%" },
  { value: "5", label: "5 · 70–89%" },
  { value: "6", label: "6 · 90–100%" },
];
const EASI_SIGNAL_OPTIONS: Option[] = [0, 1, 1.5, 2, 2.5, 3].map(value => ({
  value: String(value),
  label: String(value),
}));
const PASI_SIGNAL_OPTIONS: Option[] = [0, 1, 2, 3, 4].map(value => ({
  value: String(value),
  label: String(value),
}));
const SCORAD_SIGNAL_OPTIONS: Option[] = [0, 1, 2, 3].map(value => ({
  value: String(value),
  label: String(value),
}));
const EASI_REGIONS = [
  { key: "head", label: "Cabeça e pescoço", older: 0.1, younger: 0.2 },
  { key: "arms", label: "Membros superiores", older: 0.2, younger: 0.2 },
  { key: "trunk", label: "Tronco", older: 0.3, younger: 0.3 },
  { key: "legs", label: "Membros inferiores", older: 0.4, younger: 0.3 },
];
const PASI_REGIONS = [
  { key: "head", label: "Cabeça e pescoço", weight: 0.1 },
  { key: "arms", label: "Membros superiores", weight: 0.2 },
  { key: "trunk", label: "Tronco", weight: 0.3 },
  { key: "legs", label: "Membros inferiores", weight: 0.4 },
];
const SCALE_INFO: Record<
  ScaleName,
  { caveat: string; source: string; sourceLabel: string }
> = {
  EASI: {
    caveat:
      "Exige avaliação visual por região e profissional treinado. Não foi localizada validação específica em português brasileiro; mantenha a versão e as instruções oficiais. Não preenche campos ausentes automaticamente.",
    source:
      "https://www.homeforeczema.org/research/easi-for-clinical-signs.aspx",
    sourceLabel: "HOME: instrumento EASI e instruções",
  },
  SCORAD: {
    caveat:
      "SCORAD clínico não é PO-SCORAD nem objective SCORAD. Sintomas são autorrelato dos últimos 3 dias/noites. Status de licença para reprodução de formulários não foi confirmado; esta tela não copia itens nem ilustrações.",
    source: "https://pubmed.ncbi.nlm.nih.gov/8435513/",
    sourceLabel: "Referência primária SCORAD",
  },
  DLQI: {
    caveat:
      "Esta tela apenas registra um total informado pela médica. Use exclusivamente o DLQI-BRA autorizado, sem alterar ou reproduzir itens sem licença; Cardiff indica faixa etária ≥16 anos. A validação brasileira localizada é específica de população.",
    source:
      "https://www.cardiff.ac.uk/medicine/resources/quality-of-life-questionnaires/dermatology-life-quality-index",
    sourceLabel: "Cardiff University: DLQI e licenciamento",
  },
  SALT: {
    caveat:
      "Estimativa clínica visual da perda capilar do couro cabeludo. Não inferir causa, diagnóstico nem valor ausente; esta tela não reproduz diagramas protegidos.",
    source: "https://www.naaf.org/determining-alopecia-areata-severity/",
    sourceLabel: "NAAF: avaliação de gravidade e SALT",
  },
  Sinclair: {
    caveat:
      "Classificação visual ordinal I–V para rarefação capilar feminina, não uma fórmula ou diagnóstico. Não foram localizadas validação ou tradução brasileira; não reproduzimos imagens da escala.",
    source: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2684510/",
    sourceLabel: "Revisão clínica: graus de Sinclair",
  },
  PASI: {
    caveat:
      "Avaliação clínica de sinais e extensão por região. PASI não mede qualidade de vida, articulações ou gravidade individual abrangente; direitos sobre formulários/figuras devem ser confirmados antes de sua reprodução.",
    source: "https://dermnetnz.org/topics/pasi-score",
    sourceLabel: "DermNet: fórmula e componentes do PASI",
  },
  BSA: {
    caveat:
      "Estimativa clínica aproximada de extensão, não gravidade global. A regra da mão é aproximada; pesos adultos não devem ser extrapolados para crianças pequenas. Registre método e avaliador.",
    source:
      "https://www.anaisdedermatologia.org.br/en-consenso-latinoamericano-sobre-classificacao-da-avance-S2666275225000566",
    sourceLabel: "Consenso latino-americano de classificação",
  },
  IGA: {
    caveat:
      "IGA tem versões específicas por doença. Declare a versão autorizada em ‘Versão/instrumento’; o vIGA-AD é específico para dermatite atópica. Não é uma escala genérica intercambiável nem gera decisão clínica automática.",
    source:
      "https://www.eczemacouncil.org/investigator-global-assessment-scale",
    sourceLabel: "International Eczema Council: IGA",
  },
};

function fieldsFor(scale: ScaleName): Field[] {
  if (scale === "EASI")
    return EASI_REGIONS.flatMap(region => [
      {
        key: `${region.key}_area`,
        label: `${region.label} · área afetada`,
        kind: "select" as const,
        options: AREA_OPTIONS,
      },
      ...["eritema", "edema/papulação", "escoriação", "liquenificação"].map(
        (signal, index) => ({
          key: `${region.key}_s${index}`,
          label: `${region.label} · ${signal} (0–3)`,
          kind: "select" as const,
          options: EASI_SIGNAL_OPTIONS,
        })
      ),
    ]);
  if (scale === "SCORAD")
    return [
      {
        key: "scorad_area",
        label: "A · superfície corporal afetada (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
      ...[
        "Eritema",
        "Edema/papulação",
        "Exsudação/crostas",
        "Escoriações",
        "Liquenificação",
        "Xerose/secura",
      ].map((signal, index) => ({
        key: `scorad_s${index}`,
        label: `B · ${signal} (0–3)`,
        kind: "select" as const,
        options: SCORAD_SIGNAL_OPTIONS,
      })),
      {
        key: "scorad_itch",
        label: "C · prurido autorrelatado (0–10; média 3 dias)",
        kind: "number",
        min: 0,
        max: 10,
        step: 1,
      },
      {
        key: "scorad_sleep",
        label: "C · perda de sono autorrelatada (0–10; média 3 noites)",
        kind: "number",
        min: 0,
        max: 10,
        step: 1,
      },
    ];
  if (scale === "SALT")
    return [
      {
        key: "salt_top",
        label: "Vértex / topo · perda capilar (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
      {
        key: "salt_right",
        label: "Lado direito · perda capilar (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
      {
        key: "salt_left",
        label: "Lado esquerdo · perda capilar (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
      {
        key: "salt_back",
        label: "Posterior/occipital · perda capilar (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
    ];
  if (scale === "PASI")
    return PASI_REGIONS.flatMap(region => [
      {
        key: `${region.key}_area`,
        label: `${region.label} · área afetada`,
        kind: "select" as const,
        options: AREA_OPTIONS,
      },
      ...["Eritema", "Infiltração/espessura", "Descamação"].map(
        (signal, index) => ({
          key: `${region.key}_s${index}`,
          label: `${region.label} · ${signal} (0–4)`,
          kind: "select" as const,
          options: PASI_SIGNAL_OPTIONS,
        })
      ),
    ]);
  if (scale === "BSA")
    return [
      {
        key: "bsa_method",
        label: "Método de estimativa",
        kind: "select",
        options: [
          { value: "visual", label: "Estimativa clínica visual" },
          { value: "hand", label: "Regra da mão (aprox. 1% por mão inteira)" },
        ],
      },
      {
        key: "bsa_percent",
        label: "Superfície corporal afetada (%)",
        kind: "number",
        min: 0,
        max: 100,
        step: 0.1,
      },
    ];
  if (scale === "DLQI")
    return [
      {
        key: "dlqi_age",
        label: "Faixa etária confirmada",
        kind: "select",
        options: [
          { value: "eligible", label: "16 anos ou mais" },
          { value: "underage", label: "Menos de 16 anos" },
        ],
      },
      {
        key: "dlqi_total",
        label: "Total do DLQI-BRA aplicado separadamente (0–30)",
        kind: "number",
        min: 0,
        max: 30,
        step: 1,
      },
    ];
  if (scale === "Sinclair")
    return [
      {
        key: "sinclair_stage",
        label: "Estágio visual de rarefação feminina",
        kind: "select",
        options: ["I", "II", "III", "IV", "V"].map((value, index) => ({
          value: String(index + 1),
          label: value,
        })),
      },
    ];
  return [
    {
      key: "iga_version",
      label: "Versão e condição clínica do IGA",
      kind: "text",
      required: true,
    },
    {
      key: "iga_score",
      label: "Escore global autorizado (0–4)",
      kind: "select",
      options: [0, 1, 2, 3, 4].map(value => ({
        value: String(value),
        label: String(value),
      })),
    },
  ];
}

export function calculateDermatologyScore(
  scale: ScaleName,
  inputs: Record<string, string>
): number | null {
  const fields = fieldsFor(scale);
  const required = fields
    .filter(field => field.kind !== "text" || field.required)
    .map(field => field.key);
  if (
    scale === "EASI" &&
    inputs.age_group !== "under8" &&
    inputs.age_group !== "8plus"
  )
    return null;
  if (
    required.some(key => inputs[key] === undefined || inputs[key].trim() === "")
  )
    return null;
  for (const field of fields) {
    const raw = inputs[field.key];
    if (raw === undefined || raw.trim() === "") continue;
    if (
      field.kind === "select" &&
      !field.options?.some(option => option.value === raw)
    )
      return null;
    if (field.kind === "number") {
      const value = Number(raw);
      if (
        !Number.isFinite(value) ||
        (field.min !== undefined && value < field.min) ||
        (field.max !== undefined && value > field.max)
      )
        return null;
      if (field.step !== undefined) {
        const origin = field.min ?? 0;
        const stepCount = (value - origin) / field.step;
        if (Math.abs(stepCount - Math.round(stepCount)) > 1e-8) return null;
      }
    }
  }
  const n = (key: string) => Number(inputs[key]);
  if (scale === "EASI") {
    const weights = EASI_REGIONS.map(region =>
      inputs.age_group === "under8" ? region.younger : region.older
    );
    const value = EASI_REGIONS.reduce(
      (sum, region, index) =>
        sum +
        n(`${region.key}_area`) *
          [0, 1, 2, 3].reduce(
            (total, i) => total + n(`${region.key}_s${i}`),
            0
          ) *
          weights[index],
      0
    );
    return Number.isFinite(value) && value <= 72
      ? Math.round(value * 1000) / 1000
      : null;
  }
  if (scale === "SCORAD") {
    const intensity = [0, 1, 2, 3, 4, 5].reduce(
      (sum, i) => sum + n(`scorad_s${i}`),
      0
    );
    const value =
      n("scorad_area") / 5 +
      (7 * intensity) / 2 +
      n("scorad_itch") +
      n("scorad_sleep");
    return Number.isFinite(value) && value <= 103
      ? Math.round(value * 1000) / 1000
      : null;
  }
  if (scale === "SALT") {
    const value =
      n("salt_top") * 0.4 +
      n("salt_right") * 0.18 +
      n("salt_left") * 0.18 +
      n("salt_back") * 0.24;
    return Number.isFinite(value) && value <= 100
      ? Math.round(value * 1000) / 1000
      : null;
  }
  if (scale === "PASI") {
    const value = PASI_REGIONS.reduce(
      (sum, region) =>
        sum +
        region.weight *
          n(`${region.key}_area`) *
          [0, 1, 2].reduce((total, i) => total + n(`${region.key}_s${i}`), 0),
      0
    );
    return Number.isFinite(value) && value <= 72
      ? Math.round(value * 1000) / 1000
      : null;
  }
  if (scale === "BSA")
    return n("bsa_percent") >= 0 && n("bsa_percent") <= 100
      ? n("bsa_percent")
      : null;
  if (scale === "DLQI")
    return inputs.dlqi_age === "eligible" &&
      n("dlqi_total") >= 0 &&
      n("dlqi_total") <= 30
      ? n("dlqi_total")
      : null;
  if (scale === "Sinclair")
    return n("sinclair_stage") >= 1 && n("sinclair_stage") <= 5
      ? n("sinclair_stage")
      : null;
  return n("iga_score") >= 0 && n("iga_score") <= 4 && inputs.iga_version.trim()
    ? n("iga_score")
    : null;
}

export function DermatologyScaleCalculator({
  onSave,
}: {
  onSave: (
    scale: ScaleName,
    score: number,
    details: string
  ) => Promise<boolean>;
}) {
  const [scale, setScale] = useState<ScaleName>("EASI");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const fields = useMemo(() => fieldsFor(scale), [scale]);
  const value = useMemo(
    () => calculateDermatologyScore(scale, inputs),
    [scale, inputs]
  );
  const canAttemptSave =
    fields.every(field => (inputs[field.key] || "").trim() !== "") &&
    (scale !== "EASI" || Boolean(inputs.age_group));

  function changeScale(next: ScaleName) {
    setScale(next);
    setInputs({});
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (value === null) {
      setError(
        scale === "DLQI" && inputs.dlqi_age === "underage"
          ? "A faixa etária selecionada está fora da validação informada para o DLQI-BRA; não foi calculado nem salvo."
          : "Verifique os campos: use valores dentro dos intervalos e incrementos indicados. Nenhum escore foi salvo."
      );
      return;
    }
    const details = JSON.stringify({
      instrument: scale === "IGA" ? inputs.iga_version : scale,
      version:
        scale === "IGA"
          ? inputs.iga_version
          : "versão clínica indicada pela fonte",
      age_group: inputs.age_group || null,
      method: inputs.bsa_method || null,
      inputs,
      formula_version: "2026-12",
    });
    setError("");
    if (await onSave(scale, value, details)) setInputs({});
  }

  return (
    <form
      className="module-card clinical-form scale-calculator"
      onSubmit={event => void submit(event)}
    >
      <p className="eyebrow">AVALIAÇÃO DERMATOLÓGICA</p>
      <h2>Calcular e registrar escala</h2>
      <p className="module-muted">
        Entradas explícitas, avaliação profissional e revisão obrigatória. O
        resultado não faz diagnóstico nem recomenda tratamento.
      </p>
      <label>
        Escala
        <select
          value={scale}
          onChange={event => changeScale(event.target.value as ScaleName)}
        >
          {SCALE_NAMES.map(name => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {scale === "EASI" && (
        <label>
          Faixa etária para os multiplicadores (informada pela médica)
          <select
            value={inputs.age_group || ""}
            onChange={event =>
              setInputs({ ...inputs, age_group: event.target.value })
            }
            required
          >
            <option value="">Selecione</option>
            <option value="under8">Menor de 8 anos</option>
            <option value="8plus">8 anos ou mais</option>
          </select>
        </label>
      )}
      <div className="scale-fields">
        {fields.map(field => (
          <label key={field.key}>
            {field.label}
            {field.kind === "select" ? (
              <select
                required
                value={inputs[field.key] || ""}
                onChange={event =>
                  setInputs({ ...inputs, [field.key]: event.target.value })
                }
              >
                <option value="">Selecione avaliação</option>
                {field.options?.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                required
                type={field.kind === "text" ? "text" : "number"}
                min={field.min}
                max={field.max}
                step={field.step}
                value={inputs[field.key] || ""}
                onChange={event =>
                  setInputs({ ...inputs, [field.key]: event.target.value })
                }
              />
            )}
          </label>
        ))}
      </div>
      <div className="scale-caution">
        <b>Nota de aplicação e licença</b>
        <p>{SCALE_INFO[scale].caveat}</p>
        <a href={SCALE_INFO[scale].source} target="_blank" rel="noreferrer">
          {SCALE_INFO[scale].sourceLabel}
        </a>
      </div>
      <div className="scale-result" role="status">
        <span>Resultado calculado / informado</span>
        <b>
          {value === null
            ? "Preencha os campos para calcular"
            : value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
        </b>
        <small>
          {scale === "Sinclair"
            ? "Estágio ordinal I–V"
            : scale === "BSA" || scale === "SALT"
              ? "%"
              : "Revisão profissional obrigatória"}
        </small>
      </div>
      {error && (
        <p className="form-message" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={!canAttemptSave}>
        <span aria-hidden="true">＋</span> Salvar no histórico do paciente
      </button>
    </form>
  );
}
