import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  Check,
  CircleDollarSign,
  Pencil,
  Package,
  Plus,
  RefreshCw,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Patient } from "@/lib/patients";
import {
  DermatologyScaleCalculator,
  type ScaleName,
} from "./DermatologyScaleCalculator";
import "./ClinicalModules.css";

type Procedure = {
  id: string;
  patient_id: string;
  procedure_type: string;
  body_region: string;
  product_name: string | null;
  amount: number | null;
  amount_unit: string | null;
  lot: string | null;
  performed_at: string;
  planned_touchup_at: string | null;
  cost_amount: number | null;
  price_amount: number | null;
  before_photo_path: string | null;
  after_photo_path: string | null;
  notes: string | null;
  patients?: { full_name: string } | null;
};
type Vial = {
  id: string;
  product_name: string;
  lot: string;
  expires_at: string;
  opened_at: string | null;
  units_remaining: number;
  unit_name: string;
  unit_cost: number | null;
};
type Followup = {
  id: string;
  patient_id: string;
  procedure_id: string;
  due_at: string;
  day_offset: number;
  status: string;
  reply: string | null;
  possible_intercurrence: boolean;
  patients?: { full_name: string } | null;
  aesthetic_procedures?: { procedure_type: string; body_region: string } | null;
};
type Score = {
  id: string;
  patient_id: string;
  scale: string;
  score: number;
  recorded_at: string;
  details: string | null;
};
const FACE_REGIONS = [
  "Testa",
  "Glabela",
  "Pés de galinha",
  "Nariz",
  "Bochecha direita",
  "Bochecha esquerda",
  "Lábios",
  "Mento",
  "Mandíbula",
  "Pescoço",
];
const BODY_REGIONS = [
  "Couro cabeludo",
  "Face",
  "Pescoço",
  "Tronco",
  "Braço direito",
  "Braço esquerdo",
  "Perna direita",
  "Perna esquerda",
  "Mãos",
  "Pés",
];
const money = (v: number) =>
  `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateShort = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString("pt-BR") : "—";
const localDate = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

export function ClinicalModules({
  patient,
  setPatient,
}: {
  patient: Patient;
  setPatient: (patient: Patient) => void;
}) {
  const [tab, setTab] = useState("overview");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [vials, setVials] = useState<Vial[]>([]);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [scores, setScores] = useState<Score[]>([]);
  const [entries, setEntries] = useState<any[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingProcedureId, setEditingProcedureId] = useState<string | null>(
    null
  );
  const [region, setRegion] = useState("Testa");
  const [proc, setProc] = useState({
    procedure_type: "Toxina botulínica",
    body_region: "Testa",
    product_name: "",
    amount: "",
    amount_unit: "unidades",
    lot: "",
    performed_at: localDate(),
    planned_touchup_at: "",
    cost_amount: "",
    price_amount: "",
    notes: "",
  });
  const [stock, setStock] = useState({
    product_name: "",
    lot: "",
    expires_at: "",
    opened_at: "",
    units_remaining: "",
    unit_name: "unidades",
    unit_cost: "",
  });
  const [calc, setCalc] = useState({
    procedure_type: "Toxina botulínica",
    quantity: "",
    cost_per_unit: "",
    price: "",
    unit: "unidades",
  });

  async function load() {
    const [p, v, f, s, e] = await Promise.all([
      supabase
        .from("aesthetic_procedures")
        .select(
          "id,patient_id,procedure_type,body_region,product_name,amount,amount_unit,lot,performed_at,planned_touchup_at,cost_amount,price_amount,before_photo_path,after_photo_path,notes,patients(full_name)"
        )
        .is("deleted_at", null)
        .order("performed_at", { ascending: false })
        .limit(300),
      supabase
        .from("inventory_vials")
        .select(
          "id,product_name,lot,expires_at,opened_at,units_remaining,unit_name,unit_cost"
        )
        .is("deleted_at", null)
        .order("expires_at", { ascending: true })
        .limit(300),
      supabase
        .from("procedure_followups")
        .select(
          "id,patient_id,procedure_id,due_at,day_offset,status,reply,possible_intercurrence,patients(full_name),aesthetic_procedures(procedure_type,body_region)"
        )
        .is("deleted_at", null)
        .order("due_at", { ascending: true })
        .limit(500),
      supabase
        .from("dermatology_scores")
        .select("id,patient_id,scale,score,recorded_at,details")
        .is("deleted_at", null)
        .order("recorded_at", { ascending: false })
        .limit(300),
      supabase
        .from("financial_entries")
        .select(
          "id,patient_id,procedure_id,description,amount,status,due_at,paid_at,payment_method,created_at"
        )
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    const firstError = [p.error, v.error, f.error, s.error, e.error].find(
      Boolean
    );
    if (firstError)
      setMessage(`Falha ao carregar módulos: ${firstError.message}`);
    setProcedures((p.data || []) as unknown as Procedure[]);
    setVials((v.data || []) as Vial[]);
    setFollowups((f.data || []) as unknown as Followup[]);
    setScores((s.data || []) as Score[]);
    setEntries(e.data || []);
  }
  useEffect(() => {
    void load();
    void supabase
      .from("patients")
      .select(
        "id,full_name,preferred_name,phone,fototipo,allergies,current_medications,is_pregnant,isotretinoin_use,active"
      )
      .eq("active", true)
      .order("full_name")
      .limit(500)
      .then(({ data }) =>
        setPatients(
          (data || []).map((p: any) => ({
            ...p,
            initials: p.full_name?.slice(0, 2).toUpperCase() || "PA",
            detail: p.fototipo || "",
            tone: "#ae604d",
          }))
        )
      );
  }, []);

  const currentMonth = new Date();
  const monthProcedures = procedures.filter(p => {
    const d = new Date(p.performed_at);
    return (
      d.getMonth() === currentMonth.getMonth() &&
      d.getFullYear() === currentMonth.getFullYear()
    );
  });
  const monthlyRevenue = monthProcedures.reduce(
    (sum, p) => sum + Number(p.price_amount || 0),
    0
  );
  const monthlyReceived = entries
    .filter(entry => {
      if (entry.status !== "paid" || !entry.paid_at) return false;
      const paidAt = new Date(entry.paid_at);
      return (
        paidAt.getMonth() === currentMonth.getMonth() &&
        paidAt.getFullYear() === currentMonth.getFullYear()
      );
    })
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const pendingAmount = entries
    .filter(entry => entry.status === "pending")
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const totalProfit = monthProcedures.reduce(
    (sum, p) => sum + Number(p.price_amount || 0) - Number(p.cost_amount || 0),
    0
  );
  const mostProfitable = Object.entries(
    monthProcedures.reduce((acc: Record<string, number>, p) => {
      acc[p.procedure_type] =
        (acc[p.procedure_type] || 0) +
        Number(p.price_amount || 0) -
        Number(p.cost_amount || 0);
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1])[0];
  const upcomingRetouches = procedures.filter(
    p =>
      p.planned_touchup_at &&
      new Date(p.planned_touchup_at).getTime() >= Date.now() &&
      new Date(p.planned_touchup_at).getTime() <= Date.now() + 45 * 86400000
  );
  const expiringVials = vials.filter(
    v =>
      new Date(v.expires_at).getTime() <= Date.now() + 7 * 86400000 &&
      Number(v.units_remaining) > 0
  );
  const selectedPatient = patient.id ? patient : null;
  const computed = useMemo(() => {
    const q = Number(calc.quantity || 0);
    const c = Number(calc.cost_per_unit || 0);
    const price = Number(calc.price || 0);
    return { cost: q * c, profit: price - q * c };
  }, [calc]);

  async function saveProcedure(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!patient.id) {
      setMessage("Selecione o paciente antes de registrar o procedimento.");
      return;
    }
    setBusy(true);
    setMessage("");
    const procedureValues = {
      ...proc,
      amount: proc.amount ? Number(proc.amount) : null,
      cost_amount: proc.cost_amount ? Number(proc.cost_amount) : 0,
      price_amount: proc.price_amount ? Number(proc.price_amount) : 0,
      performed_at: new Date(`${proc.performed_at}T12:00:00`).toISOString(),
      planned_touchup_at: proc.planned_touchup_at
        ? new Date(`${proc.planned_touchup_at}T12:00:00`).toISOString()
        : null,
    };
    if (editingProcedureId) {
      const { error } = await supabase
        .from("aesthetic_procedures")
        .update(procedureValues)
        .eq("id", editingProcedureId)
        .eq("patient_id", patient.id);
      if (error) {
        setMessage(`Não foi possível atualizar: ${error.message}`);
        setBusy(false);
        return;
      }
      setEditingProcedureId(null);
      await load();
      setMessage(
        "Procedimento atualizado; paciente, profissional e lançamentos vinculados foram preservados."
      );
      setBusy(false);
      return;
    }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) {
      setMessage("Sessão expirada. Entre novamente.");
      setBusy(false);
      return;
    }
    const payload = {
      ...procedureValues,
      patient_id: patient.id,
      professional_id: user.user.id,
    };
    const { data, error } = await supabase
      .from("aesthetic_procedures")
      .insert(payload)
      .select("id")
      .single();
    if (error) {
      setMessage(`Não foi possível salvar: ${error.message}`);
      setBusy(false);
      return;
    }
    if (Number(proc.price_amount) > 0) {
      const fin = await supabase.from("financial_entries").insert({
        patient_id: patient.id,
        procedure_id: data.id,
        description: `${proc.procedure_type} · ${proc.body_region}`,
        amount: Number(proc.price_amount),
        status: "pending",
        due_at: new Date(`${proc.performed_at}T12:00:00`).toISOString(),
      });
      if (fin.error)
        setMessage(
          `Procedimento salvo, mas o lançamento financeiro não foi criado: ${fin.error.message}`
        );
    }
    setProc({ ...proc, product_name: "", amount: "", lot: "", notes: "" });
    await load();
    if (!message)
      setMessage(
        "Procedimento salvo. Acompanhamentos D+1, D+3, D+15 e D+120 foram agendados automaticamente."
      );
    setBusy(false);
  }

  function editProcedure(item: Procedure) {
    const recordPatient = patients.find(p => p.id === item.patient_id);
    if (recordPatient && patient.id !== item.patient_id)
      setPatient(recordPatient);
    setEditingProcedureId(item.id);
    setRegion(item.body_region);
    setProc({
      procedure_type: item.procedure_type,
      body_region: item.body_region,
      product_name: item.product_name || "",
      amount: item.amount == null ? "" : String(item.amount),
      amount_unit: item.amount_unit || "unidades",
      lot: item.lot || "",
      performed_at: item.performed_at.slice(0, 10),
      planned_touchup_at: item.planned_touchup_at?.slice(0, 10) || "",
      cost_amount: item.cost_amount == null ? "" : String(item.cost_amount),
      price_amount: item.price_amount == null ? "" : String(item.price_amount),
      notes: item.notes || "",
    });
  }

  async function hideProcedure(id: string) {
    if (
      !window.confirm(
        "Ocultar este procedimento da lista? O registro clínico será preservado."
      )
    )
      return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user)
      return setMessage("Sessão expirada. Entre novamente.");
    const { error } = await supabase
      .from("aesthetic_procedures")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: auth.user.id,
      })
      .eq("id", id);
    if (error)
      setMessage(`Não foi possível ocultar o procedimento: ${error.message}`);
    else {
      if (editingProcedureId === id) setEditingProcedureId(null);
      setMessage("Procedimento removido da lista; o histórico foi preservado.");
      await load();
    }
  }

  async function saveScoreEdit(
    id: string,
    scale: string,
    score: number,
    recordedAt: string,
    details: string
  ) {
    if (!scale.trim() || !recordedAt || !Number.isFinite(score)) {
      setMessage("Informe escala, pontuação válida e data para salvar.");
      return;
    }
    const { error } = await supabase
      .from("dermatology_scores")
      .update({
        scale,
        score,
        recorded_at: new Date(`${recordedAt}T12:00:00`).toISOString(),
        details: details || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error)
      setMessage(`Não foi possível atualizar a escala: ${error.message}`);
    else {
      setMessage("Escala dermatológica atualizada.");
      await load();
    }
  }

  async function hideScore(id: string) {
    if (
      !window.confirm(
        "Ocultar esta escala do histórico? O registro será preservado."
      )
    )
      return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user)
      return setMessage("Sessão expirada. Entre novamente.");
    const { error } = await supabase
      .from("dermatology_scores")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: auth.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error)
      setMessage(`Não foi possível ocultar a escala: ${error.message}`);
    else {
      setMessage("Escala removida da lista; o histórico foi preservado.");
      await load();
    }
  }

  async function uploadPhoto(
    procedureId: string,
    file: File,
    kind: "before" | "after"
  ) {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) return setMessage("Sessão expirada.");
    if (
      !["image/jpeg", "image/png"].includes(file.type) ||
      file.size > 20 * 1024 * 1024
    )
      return setMessage("A foto deve ser JPG ou PNG e ter até 20 MiB.");
    const ext =
      file.name
        .split(".")
        .pop()
        ?.replace(/[^a-z0-9]/gi, "") || "jpg";
    const path = `${user.user.id}/${patient.id}/procedures/${procedureId}/${kind}-${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("clinical-files")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError)
      return setMessage(
        `Não foi possível enviar a foto: ${uploadError.message}`
      );
    const column = kind === "before" ? "before_photo_path" : "after_photo_path";
    const { error } = await supabase
      .from("aesthetic_procedures")
      .update({ [column]: path })
      .eq("id", procedureId);
    if (error) setMessage(`Foto enviada, mas não vinculada: ${error.message}`);
    else {
      setMessage("Foto clínica vinculada ao procedimento.");
      await load();
    }
  }

  async function addVial(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const { data: user, error: userError } = await supabase.auth.getUser();
    if (userError || !user.user) {
      setMessage("Sessão expirada. Entre novamente para cadastrar o frasco.");
      setBusy(false);
      return;
    }
    const { error } = await supabase.from("inventory_vials").insert({
      ...stock,
      created_by: user.user.id,
      opened_at: stock.opened_at || null,
      units_remaining: Number(stock.units_remaining),
      unit_cost: stock.unit_cost ? Number(stock.unit_cost) : null,
    });
    setMessage(error?.message || "Frasco/lote cadastrado no estoque.");
    if (!error) {
      setStock({
        product_name: "",
        lot: "",
        expires_at: "",
        opened_at: "",
        units_remaining: "",
        unit_name: "unidades",
        unit_cost: "",
      });
      await load();
    }
    setBusy(false);
  }
  async function updateVial(id: string, units: number) {
    const { error } = await supabase
      .from("inventory_vials")
      .update({ units_remaining: units })
      .eq("id", id);
    setMessage(error?.message || "Saldo atualizado.");
    if (!error) await load();
  }
  async function saveScore(
    scale: ScaleName,
    scoreValue: number,
    details: string
  ): Promise<boolean> {
    if (!patient.id) {
      setMessage("Selecione o paciente para registrar a escala.");
      return false;
    }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) {
      setMessage("Sessão expirada. Entre novamente.");
      return false;
    }
    const { error } = await supabase.from("dermatology_scores").insert({
      patient_id: patient.id,
      professional_id: user.user.id,
      scale,
      score: scoreValue,
      details,
    });
    if (error) {
      setMessage(`Não foi possível salvar a escala: ${error.message}`);
      return false;
    }
    setMessage(
      `${scale} registrado no histórico. Revise a interpretação clinicamente.`
    );
    await load();
    return true;
  }
  async function saveFollowup(
    id: string,
    reply: string,
    status: string,
    changes?: { due_at: string; day_offset: number }
  ) {
    const concerning =
      /dor|inchad|inchaç|edema|vermelh|febre|pus|sangr|falta de ar|visão/i.test(
        reply
      );
    if (changes && (!changes.due_at || !Number.isFinite(changes.day_offset))) {
      setMessage("Informe uma data e um dia válido para o acompanhamento.");
      return;
    }
    const { error } = await supabase
      .from("procedure_followups")
      .update({
        reply: reply || null,
        status,
        ...(changes
          ? {
              due_at: new Date(`${changes.due_at}T12:00:00`).toISOString(),
              day_offset: changes.day_offset,
            }
          : {}),
        ...(status === "done"
          ? { responded_at: new Date().toISOString() }
          : {}),
        possible_intercurrence: concerning,
      })
      .eq("id", id);
    setMessage(
      error?.message ||
        (changes
          ? "Acompanhamento atualizado."
          : concerning
            ? "Resposta registrada e sinalizada para avaliação médica prioritária."
            : "Resposta do acompanhamento registrada.")
    );
    if (!error) await load();
  }

  async function cancelFollowup(id: string) {
    if (
      !window.confirm(
        "Cancelar e remover este acompanhamento da lista? O registro será preservado."
      )
    )
      return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user)
      return setMessage("Sessão expirada. Entre novamente.");
    const { error } = await supabase
      .from("procedure_followups")
      .update({
        status: "cancelled",
        deleted_at: new Date().toISOString(),
        deleted_by: auth.user.id,
      })
      .eq("id", id);
    if (error)
      setMessage(
        `Não foi possível cancelar o acompanhamento: ${error.message}`
      );
    else {
      setMessage("Acompanhamento cancelado e removido da lista.");
      await load();
    }
  }

  async function updateFinancial(
    id: string,
    values: { description: string; amount: number; due_at: string }
  ) {
    if (
      !values.description.trim() ||
      !values.due_at ||
      !Number.isFinite(values.amount) ||
      values.amount < 0
    ) {
      setMessage("Informe descrição, valor válido e vencimento para salvar.");
      return;
    }
    const { error } = await supabase
      .from("financial_entries")
      .update({
        ...values,
        due_at: new Date(`${values.due_at}T12:00:00`).toISOString(),
      })
      .eq("id", id);
    if (error)
      setMessage(`Não foi possível atualizar o lançamento: ${error.message}`);
    else {
      setMessage("Lançamento financeiro atualizado.");
      await load();
    }
  }

  async function cancelFinancial(id: string) {
    if (
      !window.confirm(
        "Cancelar e remover este lançamento financeiro da lista? O registro será preservado."
      )
    )
      return;
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user)
      return setMessage("Sessão expirada. Entre novamente.");
    const { error } = await supabase
      .from("financial_entries")
      .update({
        status: "cancelled",
        deleted_at: new Date().toISOString(),
        deleted_by: auth.user.id,
      })
      .eq("id", id);
    if (error)
      setMessage(`Não foi possível cancelar o lançamento: ${error.message}`);
    else {
      setMessage("Lançamento financeiro cancelado e removido da lista.");
      await load();
    }
  }

  return (
    <div className="dermos-modules">
      <div className="page-heading">
        <div>
          <p className="eyebrow">DERMATOLOGIA · ACESSO MÉDICO</p>
          <h1>Procedimentos e acompanhamento</h1>
          <p>
            Prontuário estético, mapa de regiões, estoque, custos e retornos. As
            sugestões não substituem a avaliação clínica.
          </p>
        </div>
        <div className="clinical-patient-select">
          <label>
            Paciente
            <select
              value={patient.id}
              onChange={e => {
                const next = patients.find(p => p.id === e.target.value);
                if (next) setPatient(next);
              }}
            >
              <option value="">Selecione</option>
              {patients.map(p => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {message && (
        <p role="status" className="module-message">
          {message}
        </p>
      )}
      <div className="module-tabs">
        {[
          ["overview", "Visão geral"],
          ["procedures", "Procedimentos"],
          ["stock", "Estoque"],
          ["calculators", "Calculadoras"],
          ["scales", "Escalas"],
          ["followups", "Pós-procedimento"],
          ["finance", "Financeiro"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "selected" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <>
          <div className="module-stats">
            <div>
              <span>Retoques próximos</span>
              <b>{upcomingRetouches.length}</b>
              <small>até 45 dias</small>
            </div>
            <div>
              <span>Frascos a vencer</span>
              <b>{expiringVials.length}</b>
              <small>com saldo restante</small>
            </div>
            <div>
              <span>Faturamento do mês</span>
              <b>{money(monthlyRevenue)}</b>
              <small>registrado por procedimento</small>
            </div>
            <div>
              <span>Mais lucrativo</span>
              <b>{mostProfitable?.[0] || "—"}</b>
              <small>
                {mostProfitable
                  ? money(mostProfitable[1])
                  : "sem registros no mês"}
              </small>
            </div>
          </div>
          <div className="module-grid">
            <section className="module-card">
              <h2>
                <CalendarClock size={18} /> Retoques a programar
              </h2>
              {upcomingRetouches.slice(0, 8).map(p => (
                <div className="module-row" key={p.id}>
                  <b>{p.patients?.full_name || "Paciente"}</b>
                  <span>
                    {p.procedure_type} · {p.body_region}
                  </span>
                  <time>{dateShort(p.planned_touchup_at)}</time>
                </div>
              ))}
              {!upcomingRetouches.length && (
                <p className="module-empty">Nenhum retoque próximo.</p>
              )}
            </section>
            <section className="module-card">
              <h2>
                <AlertTriangle size={18} /> Frascos próximos do vencimento
              </h2>
              {expiringVials.slice(0, 8).map(v => (
                <div className="module-row" key={v.id}>
                  <b>
                    {v.product_name} · lote {v.lot}
                  </b>
                  <span>
                    {v.units_remaining} {v.unit_name} restantes
                  </span>
                  <time>vence {dateShort(v.expires_at)}</time>
                  {suggestPatients(v, procedures, patients).map(p => (
                    <button
                      className="suggestion"
                      key={p.id}
                      onClick={() => setPatient(p)}
                    >
                      Considerar contato: {p.full_name}
                    </button>
                  ))}
                </div>
              ))}
              {!expiringVials.length && (
                <p className="module-empty">
                  Nenhum frasco vence nos próximos 7 dias.
                </p>
              )}
            </section>
          </div>
          <section className="module-card">
            <h2>
              <Stethoscope size={18} /> Últimos procedimentos
            </h2>
            {procedures.slice(0, 8).map(p => (
              <div className="module-row" key={p.id}>
                <b>{p.patients?.full_name || "Paciente"}</b>
                <span>
                  {p.procedure_type} · {p.body_region} ·{" "}
                  {p.product_name || "Produto não informado"}
                </span>
                <time>{dateShort(p.performed_at)}</time>
              </div>
            ))}
            {!procedures.length && (
              <p className="module-empty">Nenhum procedimento registrado.</p>
            )}
          </section>
        </>
      )}
      {tab === "procedures" && (
        <>
          <div className="module-grid">
            <form
              className="module-card clinical-form"
              onSubmit={saveProcedure}
            >
              <p className="eyebrow">REGISTRO ESTÉTICO</p>
              <h2>
                {editingProcedureId
                  ? "Editar procedimento"
                  : "Novo procedimento"}
              </h2>
              <div className="form-grid">
                <label>
                  Tipo
                  <select
                    value={proc.procedure_type}
                    onChange={e =>
                      setProc({ ...proc, procedure_type: e.target.value })
                    }
                  >
                    {[
                      "Toxina botulínica",
                      "Preenchimento",
                      "Bioestimulador",
                      "Peeling",
                      "Capilar",
                      "Laser",
                      "Outro",
                    ].map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Data
                  <input
                    type="date"
                    required
                    value={proc.performed_at}
                    onChange={e =>
                      setProc({ ...proc, performed_at: e.target.value })
                    }
                  />
                </label>
                <label className="wide">
                  Área facial (toque para selecionar)
                  <FaceMap
                    selected={region}
                    onSelect={r => {
                      setRegion(r);
                      setProc({ ...proc, body_region: r });
                    }}
                  />
                </label>
                <label>
                  Região corporal
                  <select
                    value={proc.body_region}
                    onChange={e => {
                      setRegion(e.target.value);
                      setProc({ ...proc, body_region: e.target.value });
                    }}
                  >
                    {[...new Set([...FACE_REGIONS, ...BODY_REGIONS])].map(r => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Produto / marca
                  <input
                    value={proc.product_name}
                    onChange={e =>
                      setProc({ ...proc, product_name: e.target.value })
                    }
                  />
                </label>
                <label>
                  Quantidade
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={proc.amount}
                    onChange={e => setProc({ ...proc, amount: e.target.value })}
                  />
                </label>
                <label>
                  Unidade
                  <select
                    value={proc.amount_unit}
                    onChange={e =>
                      setProc({ ...proc, amount_unit: e.target.value })
                    }
                  >
                    <option>unidades</option>
                    <option>mL</option>
                    <option>frasco</option>
                    <option>sessões</option>
                    <option>g</option>
                  </select>
                </label>
                <label>
                  Lote
                  <input
                    value={proc.lot}
                    onChange={e => setProc({ ...proc, lot: e.target.value })}
                  />
                </label>
                <label>
                  Retoque previsto
                  <input
                    type="date"
                    value={proc.planned_touchup_at}
                    onChange={e =>
                      setProc({ ...proc, planned_touchup_at: e.target.value })
                    }
                  />
                </label>
                <label>
                  Custo total
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={proc.cost_amount}
                    onChange={e =>
                      setProc({ ...proc, cost_amount: e.target.value })
                    }
                  />
                </label>
                <label>
                  Valor cobrado
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={proc.price_amount}
                    onChange={e =>
                      setProc({ ...proc, price_amount: e.target.value })
                    }
                  />
                </label>
                <label className="wide">
                  Observações
                  <textarea
                    value={proc.notes}
                    onChange={e => setProc({ ...proc, notes: e.target.value })}
                  />
                </label>
              </div>
              <button className="primary" disabled={busy}>
                {editingProcedureId ? <Check size={15} /> : <Plus size={15} />}
                {editingProcedureId
                  ? "Salvar alterações"
                  : "Salvar procedimento e lembretes"}
              </button>
              {editingProcedureId && (
                <button
                  type="button"
                  className="outline"
                  onClick={() => setEditingProcedureId(null)}
                >
                  <X size={15} /> Cancelar edição
                </button>
              )}
            </form>
            <section className="module-card">
              <h2>
                <Camera size={18} /> Mapa facial e histórico por região
              </h2>
              <FaceMap
                selected={region}
                onSelect={r => {
                  setRegion(r);
                  setProc({ ...proc, body_region: r });
                }}
              />
              <h3>{region}</h3>
              {procedures
                .filter(
                  p =>
                    p.body_region === region &&
                    (!patient.id || p.patient_id === patient.id)
                )
                .map(p => (
                  <ProcedureHistory
                    key={p.id}
                    item={p}
                    onUpload={uploadPhoto}
                    onEdit={editProcedure}
                    onDelete={hideProcedure}
                  />
                ))}
              {!procedures.some(
                p =>
                  p.body_region === region &&
                  (!patient.id || p.patient_id === patient.id)
              ) && (
                <p className="module-empty">Sem histórico para esta região.</p>
              )}
            </section>
          </div>
          <section className="module-card">
            <h2>Mapa corporal</h2>
            <div className="face-map">
              {BODY_REGIONS.map(r => (
                <button
                  type="button"
                  key={r}
                  className={region === r ? "active" : ""}
                  onClick={() => {
                    setRegion(r);
                    setProc({ ...proc, body_region: r });
                  }}
                >
                  {r}
                </button>
              ))}
            </div>
            <p className="module-muted">
              A seleção grava a região exata de cada procedimento e permite
              consultar a linha do tempo por local.
            </p>
          </section>
        </>
      )}
      {tab === "stock" && (
        <div className="module-grid">
          <form className="module-card clinical-form" onSubmit={addVial}>
            <p className="eyebrow">ESTOQUE CLÍNICO</p>
            <h2>
              <Package size={18} /> Cadastrar frasco / lote
            </h2>
            <label>
              Produto
              <input
                required
                value={stock.product_name}
                onChange={e =>
                  setStock({ ...stock, product_name: e.target.value })
                }
              />
            </label>
            <label>
              Lote
              <input
                required
                value={stock.lot}
                onChange={e => setStock({ ...stock, lot: e.target.value })}
              />
            </label>
            <div className="form-grid">
              <label>
                Validade
                <input
                  type="date"
                  required
                  value={stock.expires_at}
                  onChange={e =>
                    setStock({ ...stock, expires_at: e.target.value })
                  }
                />
              </label>
              <label>
                Abertura
                <input
                  type="date"
                  value={stock.opened_at}
                  onChange={e =>
                    setStock({ ...stock, opened_at: e.target.value })
                  }
                />
              </label>
              <label>
                Saldo atual
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={stock.units_remaining}
                  onChange={e =>
                    setStock({ ...stock, units_remaining: e.target.value })
                  }
                />
              </label>
              <label>
                Unidade
                <input
                  value={stock.unit_name}
                  onChange={e =>
                    setStock({ ...stock, unit_name: e.target.value })
                  }
                />
              </label>
              <label>
                Custo por unidade
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={stock.unit_cost}
                  onChange={e =>
                    setStock({ ...stock, unit_cost: e.target.value })
                  }
                />
              </label>
            </div>
            <button className="primary" disabled={busy}>
              <Plus size={15} /> Salvar lote
            </button>
          </form>
          <section className="module-card">
            <h2>Frascos cadastrados</h2>
            {vials.map(v => (
              <div
                className={`module-row ${new Date(v.expires_at).getTime() <= Date.now() + 7 * 86400000 ? "warning" : ""}`}
                key={v.id}
              >
                <b>
                  {v.product_name} · {v.lot}
                </b>
                <span>
                  Validade: {dateShort(v.expires_at)}
                  {v.opened_at ? ` · aberto ${dateShort(v.opened_at)}` : ""}
                </span>
                <label>
                  Unidades restantes
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={v.units_remaining}
                    onChange={e =>
                      void updateVial(v.id, Number(e.target.value))
                    }
                  />
                </label>
              </div>
            ))}
            {!vials.length && (
              <p className="module-empty">Nenhum lote cadastrado.</p>
            )}
          </section>
        </div>
      )}
      {tab === "calculators" && (
        <section className="module-card clinical-form">
          <p className="eyebrow">PLANEJAMENTO DE CUSTOS</p>
          <h2>
            <CircleDollarSign size={18} /> Calculadoras do consultório
          </h2>
          <p className="module-muted">
            Informe as quantidades definidas pela médica. O sistema calcula
            custo e margem, não recomenda dose nem substitui a avaliação de
            segurança.
          </p>
          <div className="form-grid">
            <label>
              Procedimento
              <select
                value={calc.procedure_type}
                onChange={e =>
                  setCalc({
                    ...calc,
                    procedure_type: e.target.value,
                    unit: ["Preenchimento"].includes(e.target.value)
                      ? "mL"
                      : ["Peeling", "Capilar"].includes(e.target.value)
                        ? "sessões"
                        : ["Bioestimulador"].includes(e.target.value)
                          ? "frascos"
                          : "unidades",
                  })
                }
              >
                {[
                  "Toxina botulínica",
                  "Preenchimento",
                  "Bioestimulador",
                  "Peeling",
                  "Capilar",
                ].map(x => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Quantidade prevista ({calc.unit})
              <input
                type="number"
                min="0"
                step="0.1"
                value={calc.quantity}
                onChange={e => setCalc({ ...calc, quantity: e.target.value })}
              />
            </label>
            <label>
              Custo por unidade
              <input
                type="number"
                min="0"
                step="0.01"
                value={calc.cost_per_unit}
                onChange={e =>
                  setCalc({ ...calc, cost_per_unit: e.target.value })
                }
              />
            </label>
            <label>
              Preço cobrado
              <input
                type="number"
                min="0"
                step="0.01"
                value={calc.price}
                onChange={e => setCalc({ ...calc, price: e.target.value })}
              />
            </label>
          </div>
          <div className="calc-result">
            <span>
              Custo estimado <b>{money(computed.cost)}</b>
            </span>
            <span>
              Lucro bruto <b>{money(computed.profit)}</b>
            </span>
          </div>
          {selectedPatient && (
            <div className="clinical-alert">
              <AlertTriangle size={18} />
              <div>
                <b>Revisão clínica obrigatória</b>
                <p>
                  {selectedPatient.isotretinoin_use === true
                    ? "Uso de isotretinoína registrado: reavalie indicação, timing e riscos antes de qualquer procedimento."
                    : "Confirme medicações e histórico antes do procedimento."}{" "}
                  {selectedPatient.is_pregnant === true
                    ? "Gestação registrada: interrompa o planejamento e faça avaliação médica específica."
                    : ""}{" "}
                  {calc.procedure_type === "Peeling" && selectedPatient.fototipo
                    ? `Fototipo ${selectedPatient.fototipo}: considere risco de discromia e protocolo adequado.`
                    : ""}
                </p>
                <small>
                  Alertas informativos; o sistema não declara um procedimento
                  permitido ou proibido.
                </small>
              </div>
            </div>
          )}
        </section>
      )}
      {tab === "scales" && (
        <div className="module-grid">
          <DermatologyScaleCalculator onSave={saveScore} />
          <section className="module-card">
            <h2>Histórico de escalas</h2>
            {scores
              .filter(s => !patient.id || s.patient_id === patient.id)
              .map(s => (
                <ScoreRow
                  key={s.id}
                  item={s}
                  onSave={saveScoreEdit}
                  onDelete={hideScore}
                />
              ))}
            {!scores.some(s => !patient.id || s.patient_id === patient.id) && (
              <p className="module-empty">
                Selecione paciente para ver o histórico.
              </p>
            )}
          </section>
        </div>
      )}
      {tab === "followups" && (
        <section className="module-card">
          <h2>Acompanhamentos e intercorrências</h2>
          <p className="module-muted">
            Os lembretes são internos. Nenhuma mensagem é enviada
            automaticamente.
          </p>
          {followups
            .filter(
              f =>
                f.status !== "cancelled" &&
                (!patient.id || f.patient_id === patient.id)
            )
            .map(f => (
              <FollowupRow
                key={f.id}
                item={f}
                onSave={saveFollowup}
                onCancel={cancelFollowup}
              />
            ))}
          {!followups.some(
            f =>
              f.status !== "cancelled" &&
              (!patient.id || f.patient_id === patient.id)
          ) && <p className="module-empty">Nenhum contato pendente.</p>}
        </section>
      )}
      {tab === "finance" && (
        <div className="module-grid">
          <section className="module-card">
            <h2>Faturamento mensal</h2>
            <div className="calc-result">
              <span>
                Receita <b>{money(monthlyRevenue)}</b>
              </span>
              <span>
                Recebido no mês <b>{money(monthlyReceived)}</b>
              </span>
              <span>
                Pendente <b>{money(pendingAmount)}</b>
              </span>
              <span>
                Custos{" "}
                <b>
                  {money(
                    monthProcedures.reduce(
                      (s, p) => s + Number(p.cost_amount || 0),
                      0
                    )
                  )}
                </b>
              </span>
              <span>
                Lucro bruto <b>{money(totalProfit)}</b>
              </span>
            </div>
            <p className="module-muted">
              Baseado nos procedimentos registrados neste mês.
            </p>
          </section>
          <section className="module-card">
            <h2>Pagamentos por paciente</h2>
            {entries
              .filter(e => !patient.id || e.patient_id === patient.id)
              .map(e => (
                <FinancialRow
                  key={e.id}
                  entry={e}
                  refresh={load}
                  onMessage={setMessage}
                  onSave={updateFinancial}
                  onCancel={cancelFinancial}
                />
              ))}
            {!entries.some(e => !patient.id || e.patient_id === patient.id) && (
              <p className="module-empty">Nenhum lançamento financeiro.</p>
            )}
          </section>
        </div>
      )}
      <div className="module-footer">
        <button className="outline" onClick={() => void load()}>
          <RefreshCw size={14} /> Atualizar dados
        </button>
        <span>
          Novas funções restritas a perfis owner/doctor. Sem mensagens
          automáticas.
        </span>
      </div>
    </div>
  );
}

function suggestPatients(
  vial: Vial,
  procedures: Procedure[],
  patients: Patient[]
) {
  const ids = new Set(
    procedures
      .filter(
        p => p.product_name?.toLowerCase() === vial.product_name.toLowerCase()
      )
      .map(p => p.patient_id)
  );
  return patients.filter(p => ids.has(p.id)).slice(0, 2);
}

const FACE_HOTSPOTS = [
  { name: "Testa", x: 50, y: 18 },
  { name: "Glabela", x: 50, y: 31 },
  { name: "Pés de galinha", x: 76, y: 38 },
  { name: "Nariz", x: 50, y: 47 },
  { name: "Bochecha direita", x: 29, y: 52 },
  { name: "Bochecha esquerda", x: 71, y: 52 },
  { name: "Lábios", x: 50, y: 65 },
  { name: "Mento", x: 50, y: 76 },
  { name: "Mandíbula", x: 27, y: 70 },
  { name: "Pescoço", x: 50, y: 94 },
];

function FaceMap({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (region: string) => void;
}) {
  return (
    <div className="face-map-illustration">
      <div className="face-diagram">
        <svg viewBox="0 0 180 250" role="img" aria-label="Mapa facial frontal">
          <path
            className="face-outline"
            d="M90 12 C51 12 35 40 38 81 C40 124 56 157 76 170 L76 207 L104 207 L104 170 C124 157 140 124 142 81 C145 40 129 12 90 12Z"
          />
          <path
            className="face-line"
            d="M58 77 Q70 68 82 77 M98 77 Q110 68 122 77"
          />
          <path
            className="face-line"
            d="M90 79 L86 108 Q90 113 96 108 M75 130 Q90 138 105 130"
          />
          <path className="face-neck" d="M76 171 L76 224 M104 171 L104 224" />
        </svg>
        {FACE_HOTSPOTS.map(point => (
          <button
            key={point.name}
            type="button"
            className={`face-hotspot ${selected === point.name ? "active" : ""}`}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
            aria-label={`Selecionar região ${point.name}`}
            aria-pressed={selected === point.name}
            title={point.name}
            onClick={() => onSelect(point.name)}
          />
        ))}
      </div>
      <div className="face-region-legend">
        <b>Região selecionada</b>
        <span>{selected}</span>
      </div>
      <div className="face-region-list" aria-label="Regiões faciais">
        {FACE_REGIONS.map(name => (
          <button
            key={name}
            type="button"
            className={selected === name ? "active" : ""}
            onClick={() => onSelect(name)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProcedureHistory({
  item,
  onUpload,
  onEdit,
  onDelete,
}: {
  item: Procedure;
  onUpload: (id: string, file: File, kind: "before" | "after") => void;
  onEdit: (item: Procedure) => void;
  onDelete: (id: string) => void;
}) {
  const [photos, setPhotos] = useState<{
    before: string | null;
    after: string | null;
  }>({ before: null, after: null });
  useEffect(() => {
    let current = true;
    void Promise.all([
      item.before_photo_path
        ? supabase.storage
            .from("clinical-files")
            .createSignedUrl(item.before_photo_path, 600)
        : Promise.resolve({ data: null, error: null }),
      item.after_photo_path
        ? supabase.storage
            .from("clinical-files")
            .createSignedUrl(item.after_photo_path, 600)
        : Promise.resolve({ data: null, error: null }),
    ]).then(([before, after]) => {
      if (current)
        setPhotos({
          before: before.data?.signedUrl || null,
          after: after.data?.signedUrl || null,
        });
    });
    return () => {
      current = false;
    };
  }, [item.before_photo_path, item.after_photo_path]);
  return (
    <div className="procedure-history">
      <b>
        {dateShort(item.performed_at)} · {item.procedure_type}
      </b>
      <span>
        {item.product_name || "Produto não informado"} · {item.amount ?? "—"}{" "}
        {item.amount_unit || ""} · lote {item.lot || "—"}
      </span>
      <small>
        Retoque: {dateShort(item.planned_touchup_at)} ·{" "}
        {money(Number(item.price_amount || 0))}
      </small>
      <div className="record-actions">
        <button type="button" className="outline" onClick={() => onEdit(item)}>
          <Pencil size={14} /> Editar
        </button>
        <button
          type="button"
          className="outline danger-action"
          onClick={() => onDelete(item.id)}
        >
          <Trash2 size={14} /> Remover da lista
        </button>
      </div>
      <div className="photo-comparison">
        <figure>
          <figcaption>Antes</figcaption>
          {photos.before ? (
            <img
              src={photos.before}
              alt={`Antes do procedimento em ${dateShort(item.performed_at)}`}
            />
          ) : (
            <span className="photo-placeholder">
              Foto anterior não registrada
            </span>
          )}
        </figure>
        <figure>
          <figcaption>Depois</figcaption>
          {photos.after ? (
            <img
              src={photos.after}
              alt={`Depois do procedimento em ${dateShort(item.performed_at)}`}
            />
          ) : (
            <span className="photo-placeholder">
              Foto posterior não registrada
            </span>
          )}
        </figure>
      </div>
      <label>
        Enviar foto antes
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) onUpload(item.id, f, "before");
          }}
        />
      </label>
      <label>
        Enviar foto depois
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) onUpload(item.id, f, "after");
          }}
        />
      </label>
    </div>
  );
}

function ScoreRow({
  item,
  onSave,
  onDelete,
}: {
  item: Score;
  onSave: (
    id: string,
    scale: string,
    score: number,
    recordedAt: string,
    details: string
  ) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [scale, setScale] = useState(item.scale);
  const [score, setScore] = useState(String(item.score));
  const [recordedAt, setRecordedAt] = useState(item.recorded_at.slice(0, 10));
  const [details, setDetails] = useState(item.details || "");
  return (
    <div className="module-row record-row">
      {editing ? (
        <>
          <label>
            Escala
            <input
              value={scale}
              onChange={event => setScale(event.target.value)}
            />
          </label>
          <label>
            Pontuação
            <input
              type="number"
              step="any"
              value={score}
              onChange={event => setScore(event.target.value)}
            />
          </label>
          <label>
            Data
            <input
              type="date"
              value={recordedAt}
              onChange={event => setRecordedAt(event.target.value)}
            />
          </label>
          <label>
            Observações
            <input
              value={details}
              onChange={event => setDetails(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="outline"
            onClick={() => {
              onSave(item.id, scale, Number(score), recordedAt, details);
              setEditing(false);
            }}
          >
            <Check size={14} /> Salvar
          </button>
          <button
            type="button"
            className="outline"
            onClick={() => setEditing(false)}
          >
            <X size={14} /> Cancelar
          </button>
        </>
      ) : (
        <>
          <b>
            {item.scale}: {item.score}
          </b>
          <span>{item.details || "Sem observações"}</span>
          <time>{dateShort(item.recorded_at)}</time>
          <button
            type="button"
            className="outline"
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} /> Editar
          </button>
          <button
            type="button"
            className="outline danger-action"
            onClick={() => onDelete(item.id)}
          >
            <Trash2 size={14} /> Remover
          </button>
        </>
      )}
    </div>
  );
}

function FollowupRow({
  item,
  onSave,
  onCancel,
}: {
  item: Followup;
  onSave: (
    id: string,
    reply: string,
    status: string,
    changes?: { due_at: string; day_offset: number }
  ) => void;
  onCancel: (id: string) => void;
}) {
  const [reply, setReply] = useState(item.reply || "");
  const [editing, setEditing] = useState(false);
  const [dueAt, setDueAt] = useState(item.due_at.slice(0, 10));
  const [dayOffset, setDayOffset] = useState(String(item.day_offset));
  const late = new Date(item.due_at).getTime() < Date.now();
  return (
    <div
      className={`followup-row ${item.possible_intercurrence ? "danger" : late ? "warning" : ""}`}
    >
      <div>
        <b>
          {item.patients?.full_name || "Paciente"} ·{" "}
          {item.day_offset === 0 ? "Retoque" : `D+${item.day_offset}`}
        </b>
        <small>
          {item.aesthetic_procedures?.procedure_type} ·{" "}
          {item.aesthetic_procedures?.body_region} · previsto{" "}
          {dateShort(item.due_at)}
        </small>
      </div>
      {item.status === "done" && (
        <span className="record-status">Resposta registrada</span>
      )}
      {item.possible_intercurrence && (
        <strong>
          <AlertTriangle size={15} /> Possível intercorrência: avaliação médica
        </strong>
      )}
      <textarea
        value={reply}
        onChange={e => setReply(e.target.value)}
        placeholder="Registrar resposta recebida; não envie dados automaticamente"
      />
      {editing && (
        <div className="record-edit-fields">
          <label>
            Data prevista
            <input
              type="date"
              value={dueAt}
              onChange={event => setDueAt(event.target.value)}
            />
          </label>
          <label>
            Dia após procedimento
            <input
              type="number"
              min="0"
              value={dayOffset}
              onChange={event => setDayOffset(event.target.value)}
            />
          </label>
        </div>
      )}
      <div className="record-actions">
        <button
          type="button"
          className="outline"
          onClick={() => onSave(item.id, reply, "done")}
        >
          <Check size={14} /> Registrar resposta
        </button>
        {editing ? (
          <>
            <button
              type="button"
              className="outline"
              onClick={() => {
                onSave(item.id, reply, item.status, {
                  due_at: dueAt,
                  day_offset: Number(dayOffset),
                });
                setEditing(false);
              }}
            >
              <Check size={14} /> Salvar edição
            </button>
            <button
              type="button"
              className="outline"
              onClick={() => setEditing(false)}
            >
              <X size={14} /> Cancelar edição
            </button>
          </>
        ) : (
          <button
            type="button"
            className="outline"
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} /> Editar
          </button>
        )}
        <button
          type="button"
          className="outline danger-action"
          onClick={() => onCancel(item.id)}
        >
          <Trash2 size={14} /> Cancelar acompanhamento
        </button>
      </div>
    </div>
  );
}
function FinancialRow({
  entry,
  refresh,
  onMessage,
  onSave,
  onCancel,
}: {
  entry: any;
  refresh: () => Promise<void>;
  onMessage: (s: string) => void;
  onSave: (
    id: string,
    values: { description: string; amount: number; due_at: string }
  ) => void;
  onCancel: (id: string) => void;
}) {
  const [method, setMethod] = useState(entry.payment_method || "");
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(entry.description || "");
  const [amount, setAmount] = useState(String(entry.amount ?? ""));
  const [dueAt, setDueAt] = useState(entry.due_at?.slice(0, 10) || "");
  async function paid() {
    const { error } = await supabase
      .from("financial_entries")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        payment_method: method || null,
      })
      .eq("id", entry.id);
    onMessage(error?.message || "Pagamento confirmado.");
    if (!error) await refresh();
  }
  return (
    <div className="module-row">
      <b>
        {entry.description} · {money(entry.amount)}
      </b>
      <span>
        {entry.status === "paid"
          ? `Pago ${dateShort(entry.paid_at)}`
          : `Pendente · vence ${dateShort(entry.due_at)}`}
      </span>
      {editing && (
        <div className="record-edit-fields">
          <label>
            Descrição
            <input
              value={description}
              onChange={event => setDescription(event.target.value)}
            />
          </label>
          <label>
            Valor
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={event => setAmount(event.target.value)}
            />
          </label>
          <label>
            Vencimento
            <input
              type="date"
              value={dueAt}
              onChange={event => setDueAt(event.target.value)}
            />
          </label>
        </div>
      )}
      {entry.status !== "paid" && (
        <>
          <select
            aria-label="Meio de pagamento"
            value={method}
            onChange={event => setMethod(event.target.value)}
          >
            <option value="">Meio de pagamento</option>
            <option>Pix</option>
            <option>Cartão</option>
            <option>Dinheiro</option>
            <option>Transferência</option>
            <option>Outro</option>
          </select>
          <button className="outline" onClick={() => void paid()}>
            Marcar pago
          </button>
        </>
      )}
      <div className="record-actions">
        {editing ? (
          <>
            <button
              type="button"
              className="outline"
              onClick={() => {
                onSave(entry.id, {
                  description,
                  amount: Number(amount),
                  due_at: dueAt,
                });
                setEditing(false);
              }}
            >
              <Check size={14} /> Salvar edição
            </button>
            <button
              type="button"
              className="outline"
              onClick={() => setEditing(false)}
            >
              <X size={14} /> Cancelar edição
            </button>
          </>
        ) : (
          <button
            type="button"
            className="outline"
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} /> Editar
          </button>
        )}
        <button
          type="button"
          className="outline danger-action"
          onClick={() => onCancel(entry.id)}
        >
          <Trash2 size={14} /> Cancelar lançamento
        </button>
      </div>
    </div>
  );
}
