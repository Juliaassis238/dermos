import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CircleStop,
  ClipboardList,
  Mic,
  Plus,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Patient } from "@/lib/patients";
import type { AppRole } from "@/lib/access";
import "./ClinicalRecord.css";

type Note = {
  chief_complaint: string;
  history: string;
  habits_and_routine: string;
  medications_mentioned: string;
  allergies_mentioned: string;
  physical_exam: string;
  dermoscopic_exam: string;
  assessment: string;
  plan: string;
  fototipo: string;
  topography: string;
  lesion_description: string;
};
type AiResult = {
  transcript: string;
  draft: Record<string, string>;
  must_review: true;
  audio_attachment_id?: string;
};
const blank = (patient: Patient): Note => ({
  chief_complaint: "",
  history: "",
  habits_and_routine: "",
  medications_mentioned: "",
  allergies_mentioned: "",
  physical_exam: "",
  dermoscopic_exam: "",
  assessment: "",
  plan: "",
  fototipo: patient.fototipo || "",
  topography: "",
  lesion_description: "",
});
const stamp = (v?: string | null) =>
  v
    ? new Date(v).toLocaleString("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";

export function ClinicalRecord({
  patient,
  role,
  go,
}: {
  patient: Patient;
  role: AppRole | null;
  go: (
    view: "patients" | "photos" | "lesions" | "prescription" | "exams"
  ) => void;
}) {
  const [form, setForm] = useState<Note>(() => blank(patient));
  const formRef = useRef(form);
  const encounterId = useRef<string | null>(null);
  const parentEncounterId = useRef<string | null>(null);
  const audioAttachmentId = useRef<string | null>(null);
  const activePatientId = useRef(patient.id);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const [items, setItems] = useState<any[]>([]);
  const [audioByEncounter, setAudioByEncounter] = useState<
    Record<string, { id: string; url: string; name: string }>
  >({});
  const [message, setMessage] = useState("");
  const [saveState, setSaveState] = useState("Sem alterações pendentes");
  const [saving, setSaving] = useState(false);
  const [aiSource, setAiSource] = useState(false);
  const [aiReviewed, setAiReviewed] = useState(false);
  const [aiTranscript, setAiTranscript] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [pendingCancel, setPendingCancel] = useState<any | null>(null);
  const [canceling, setCanceling] = useState(false);
  const canUseAI = role === "owner" || role === "doctor";

  function setNote(next: Note, markDirty = true) {
    formRef.current = next;
    setForm(next);
    if (markDirty) {
      dirty.current = true;
      setSaveState("Alterações pendentes de salvamento");
    }
  }
  async function loadHistory() {
    if (!patient.id || patient.id.startsWith("test-")) {
      setAudioByEncounter({});
      return;
    }
    const { data, error } = await supabase
      .from("encounters")
      .select(
        "id,patient_id,professional_id,status,parent_encounter_id,chief_complaint,history,habits_and_routine,medications_mentioned,allergies_mentioned,physical_exam,dermoscopic_exam,assessment,plan,fototipo,topography,lesion_description,ai_draft_source,ai_draft_reviewed_at,signed_at,created_at,updated_at"
      )
      .eq("patient_id", patient.id)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      setMessage(`Não foi possível carregar o histórico: ${error.message}`);
      return;
    }
    setItems(data || []);
    const { data: attachments } = await supabase
      .from("attachments")
      .select("id,encounter_id,storage_path,display_name")
      .eq("patient_id", patient.id)
      .eq("kind", "consultation_audio")
      .is("deleted_at", null)
      .not("encounter_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(100);
    const entries = await Promise.all(
      (attachments || []).map(async attachment => {
        const signed = await supabase.storage
          .from("clinical-files")
          .createSignedUrl(attachment.storage_path, 60 * 60);
        return signed.data?.signedUrl && attachment.encounter_id
          ? [
              attachment.encounter_id,
              {
                id: attachment.id,
                url: signed.data.signedUrl,
                name: attachment.display_name,
              },
            ]
          : null;
      })
    );
    setAudioByEncounter(
      Object.fromEntries(
        entries.filter(Boolean) as [
          string,
          { id: string; url: string; name: string },
        ][]
      )
    );
  }
  useEffect(() => {
    activePatientId.current = patient.id;
    encounterId.current = null;
    parentEncounterId.current = null;
    audioAttachmentId.current = null;
    dirty.current = false;
    setSelected(null);
    setSelectedStatus(null);
    setPendingCancel(null);
    setAiSource(false);
    setAiReviewed(false);
    setAiTranscript("");
    setNote(blank(patient), false);
    void loadHistory();
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (dirty.current) void persist(formRef.current);
    };
  }, [patient.id]);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (active) setCurrentUserId(error ? null : data.user?.id || null);
    });
    return () => {
      active = false;
    };
  }, []);

  async function persist(snapshot = formRef.current) {
    const targetPatientId = patient.id;
    const targetEncounterId = encounterId.current;
    const targetParentId = parentEncounterId.current;
    const targetAiSource = aiSource;
    const targetAudioAttachmentId = audioAttachmentId.current;
    if (!patient.id || patient.id.startsWith("test-")) {
      setSaveState("Rascunho apenas nesta sessão; nenhum dado foi enviado.");
      return;
    }
    setSaving(true);
    setSaveState("Salvando…");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setSaving(false);
      setSaveState("Não foi possível validar a sessão");
      return;
    }
    const values = {
      ...snapshot,
      patient_id: targetPatientId,
      professional_id: userData.user.id,
      ai_draft_source: targetAiSource,
      parent_encounter_id: targetParentId,
    };
    let result;
    if (targetEncounterId) {
      result = await supabase
        .from("encounters")
        .update({ ...values, updated_at: new Date().toISOString() })
        .eq("id", targetEncounterId)
        .select("id")
        .single();
    } else {
      result = await supabase
        .from("encounters")
        .insert({ ...values, status: "draft" })
        .select("id")
        .single();
      if (result.data?.id && activePatientId.current === targetPatientId)
        encounterId.current = result.data.id;
    }
    if (activePatientId.current !== targetPatientId) return;
    setSaving(false);
    if (result.error) {
      setSaveState("Falha ao salvar");
      setMessage(`Salvamento não concluído: ${result.error.message}`);
      return;
    }
    if (targetAudioAttachmentId && result.data?.id) {
      const { error: audioLinkError } = await supabase
        .from("attachments")
        .update({ encounter_id: result.data.id })
        .eq("id", targetAudioAttachmentId)
        .eq("patient_id", targetPatientId);
      if (audioLinkError)
        setMessage(
          `Evolução salva, mas não foi possível vinculá-la ao áudio: ${audioLinkError.message}`
        );
    }
    dirty.current = false;
    setSaveState(
      `Rascunho salvo às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    );
    setMessage("");
    if (!selected) await loadHistory();
  }
  useEffect(() => {
    if (!dirty.current) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void persist(formRef.current);
    }, 900);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [form, aiSource]);

  async function openNote(item: any) {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = undefined;
    if (dirty.current) {
      await persist(formRef.current);
      if (dirty.current) return;
    }
    encounterId.current = item.id;
    parentEncounterId.current = item.parent_encounter_id || null;
    audioAttachmentId.current = audioByEncounter[item.id]?.id || null;
    setSelected(item.id);
    setSelectedStatus(item.status);
    dirty.current = false;
    setAiSource(!!item.ai_draft_source);
    setAiReviewed(!!item.ai_draft_reviewed_at);
    setNote(
      {
        chief_complaint: item.chief_complaint || "",
        history: item.history || "",
        habits_and_routine: item.habits_and_routine || "",
        medications_mentioned: item.medications_mentioned || "",
        allergies_mentioned: item.allergies_mentioned || "",
        physical_exam: item.physical_exam || "",
        dermoscopic_exam: item.dermoscopic_exam || "",
        assessment: item.assessment || "",
        plan: item.plan || "",
        fototipo: item.fototipo || "",
        topography: item.topography || "",
        lesion_description: item.lesion_description || "",
      },
      false
    );
    setSaveState(
      item.status === "signed"
        ? `Evolução assinada · ${stamp(item.signed_at)}`
        : "Rascunho carregado"
    );
    setAiTranscript("");
    setMessage("");
  }
  async function newNote() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = undefined;
    if (dirty.current) {
      await persist(formRef.current);
      if (dirty.current) return;
    }
    encounterId.current = null;
    parentEncounterId.current = null;
    audioAttachmentId.current = null;
    setSelected(null);
    setSelectedStatus(null);
    dirty.current = false;
    setAiSource(false);
    setAiReviewed(false);
    setAiTranscript("");
    setNote(blank(patient), false);
    setSaveState("Nova evolução · preenchimento não salvo");
    setMessage("");
  }
  function newAmendment() {
    if (!selected) return;
    parentEncounterId.current = selected;
    encounterId.current = null;
    audioAttachmentId.current = null;
    setSelected(null);
    setSelectedStatus(null);
    dirty.current = false;
    setAiSource(false);
    setAiReviewed(false);
    setAiTranscript("");
    setNote({ ...formRef.current }, true);
    setSaveState("Adendo · alterações ainda não salvas");
    setMessage(
      "A evolução original assinada será preservada. Este adendo será salvo e assinado separadamente."
    );
  }
  async function saveAudio(blob: Blob, sourcePatientId: string) {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user)
      throw new Error("Sessão expirada. Entre novamente.");
    const extension = blob.type.includes("mp4")
      ? "m4a"
      : blob.type.includes("ogg")
        ? "ogg"
        : "webm";
    const path = `${userData.user.id}/${sourcePatientId}/consultation-${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("clinical-files")
      .upload(path, blob, {
        contentType: blob.type || "audio/webm",
        upsert: false,
      });
    if (uploadError)
      throw new Error(
        `Não foi possível salvar o áudio privado: ${uploadError.message}`
      );
    const { data: attachment, error: attachmentError } = await supabase
      .from("attachments")
      .insert({
        patient_id: sourcePatientId,
        uploaded_by: userData.user.id,
        kind: "consultation_audio",
        storage_path: path,
        display_name: `Áudio da consulta · ${new Date().toLocaleString("pt-BR")}`,
        mime_type: blob.type || "audio/webm",
        size_bytes: blob.size,
      })
      .select("id")
      .single();
    if (attachmentError) {
      await supabase.storage.from("clinical-files").remove([path]);
      throw new Error(
        `Não foi possível registrar o áudio privado: ${attachmentError.message}`
      );
    }
    return attachment.id as string;
  }

  async function deleteAudio(encounterIdToDelete: string) {
    const audio = audioByEncounter[encounterIdToDelete];
    if (
      !audio ||
      !window.confirm(
        "Excluir o arquivo privado de áudio e removê-lo da consulta? O registro será preservado no histórico de auditoria."
      )
    )
      return;
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setMessage("Sessão expirada. Entre novamente para excluir o áudio.");
      return;
    }
    const { data: attachment, error: findError } = await supabase
      .from("attachments")
      .select("storage_path")
      .eq("id", audio.id)
      .is("deleted_at", null)
      .single();
    if (findError || !attachment) {
      setMessage(
        `Não foi possível localizar o áudio: ${findError?.message || "anexo inexistente"}`
      );
      return;
    }
    const { error: storageError } = await supabase.storage
      .from("clinical-files")
      .remove([attachment.storage_path]);
    if (storageError) {
      setMessage(
        `Não foi possível excluir o arquivo privado: ${storageError.message}`
      );
      return;
    }
    const { data: hiddenAttachment, error: deleteError } = await supabase
      .from("attachments")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: userData.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", audio.id)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (deleteError || !hiddenAttachment) {
      setMessage(
        `O arquivo foi apagado do armazenamento, mas o registro ainda não foi removido da consulta. Tente novamente para concluir a atualização. ${deleteError?.message || "O anexo não foi localizado."}`
      );
      return;
    }
    setAudioByEncounter(current => {
      const next = { ...current };
      delete next[encounterIdToDelete];
      return next;
    });
    if (audioAttachmentId.current === audio.id)
      audioAttachmentId.current = null;
    setMessage(
      "Áudio privado excluído; o registro foi preservado na auditoria."
    );
  }

  async function importAi(result: AiResult, sourcePatientId: string) {
    if (sourcePatientId !== activePatientId.current) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = undefined;
    if (dirty.current) {
      await persist(formRef.current);
      if (dirty.current || sourcePatientId !== activePatientId.current) return;
    }
    const d = result.draft;
    const current = blank(patient);
    current.chief_complaint = d.queixa_principal || "";
    current.history = d.historia || "";
    current.habits_and_routine = d.habitos_e_rotina || "";
    current.medications_mentioned = d.medicamentos_mencionados || "";
    current.allergies_mentioned = d.alergias_mencionadas || "";
    current.physical_exam = d.exame_dermatologico || "";
    current.dermoscopic_exam = d.dermatoscopia || "";
    current.assessment = d.hipoteses_mencionadas || "";
    current.plan = d.conduta_mencionada || "";
    setAiTranscript(result.transcript);
    audioAttachmentId.current = result.audio_attachment_id || null;
    setAiSource(true);
    setAiReviewed(false);
    setSelected(null);
    setSelectedStatus(null);
    encounterId.current = null;
    parentEncounterId.current = null;
    setNote(current, true);
    setMessage(
      "Rascunho estruturado pela IA. Revise cada campo e confirme que revisou antes de assinar. Escolha abaixo se deseja manter o áudio privado."
    );
  }
  async function signNote() {
    if (selectedStatus === "signed") return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = undefined;
    if (dirty.current) {
      await persist(formRef.current);
      if (dirty.current) return;
    }
    if (!encounterId.current) {
      await persist(formRef.current);
      if (!encounterId.current) return;
    }
    if (aiSource && !aiReviewed) {
      setMessage(
        "A assinatura está bloqueada até a médica confirmar a revisão do rascunho da IA."
      );
      return;
    }
    setSaving(true);
    const reviewedAt = aiSource ? new Date().toISOString() : null;
    const { error } = await supabase
      .from("encounters")
      .update({
        status: "signed",
        signed_at: new Date().toISOString(),
        ai_draft_reviewed_at: reviewedAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", encounterId.current);
    setSaving(false);
    setMessage(
      error
        ? `Não foi possível finalizar a evolução: ${error.message}`
        : "Evolução assinada e registrada no histórico."
    );
    if (!error) {
      dirty.current = false;
      setSaveState("Evolução assinada");
      await loadHistory();
    }
  }
  async function cancelEncounter(item: any) {
    if (canceling) return;
    setCanceling(true);
    setMessage("");
    const targetPatientId = patient.id;
    try {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = undefined;
      if (dirty.current) {
        await persist(formRef.current);
        if (dirty.current) {
          setPendingCancel(null);
          setCanceling(false);
          return;
        }
      }

      const { data: userData, error: userError } =
        await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (userError || !userId)
        throw new Error("Sessão expirada. Entre novamente.");
      if (role !== "owner" && item.professional_id !== userId)
        throw new Error(
          "Somente a pessoa autora ou a responsável da clínica pode cancelar esta evolução."
        );
      if (item.status !== "draft" && item.status !== "signed")
        throw new Error(
          "Esta evolução não está mais ativa e não pode ser cancelada."
        );

      // A alteração é intencionalmente limitada ao status. Conteúdo, autoria,
      // assinatura e eventuais adendos permanecem íntegros para auditoria.
      const { data, error } = await supabase
        .from("encounters")
        .update({ status: "cancelled" })
        .eq("id", item.id)
        .eq("status", item.status)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error(
          "O registro mudou ou não está autorizado. Atualize o histórico e tente novamente."
        );

      if (activePatientId.current !== targetPatientId) return;
      if (selected === item.id) {
        encounterId.current = null;
        parentEncounterId.current = null;
        audioAttachmentId.current = null;
        dirty.current = false;
        setSelected(null);
        setSelectedStatus(null);
        setAiSource(false);
        setAiReviewed(false);
        setAiTranscript("");
        setNote(blank(patient), false);
        setSaveState(
          "Evolução cancelada · preservada no histórico de auditoria"
        );
      }
      setPendingCancel(null);
      setMessage(
        "Evolução cancelada. O conteúdo original e os registros de auditoria foram preservados."
      );
      await loadHistory();
    } catch (error) {
      if (activePatientId.current === targetPatientId) {
        const detail = error instanceof Error ? error.message : String(error);
        setMessage(
          `Não foi possível cancelar a evolução. Nenhum conteúdo foi apagado. Verifique sua autorização ou tente novamente. (${detail})`
        );
      }
    } finally {
      setCanceling(false);
    }
  }
  function change(field: keyof Note, value: string) {
    setNote({ ...formRef.current, [field]: value });
  }
  const readOnly = selectedStatus === "signed";
  async function navigateAfterSave(
    view: "photos" | "lesions" | "prescription" | "exams"
  ) {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = undefined;
    if (dirty.current) await persist(formRef.current);
    if (!dirty.current) go(view);
  }

  return (
    <div className="clinical-record">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PRONTUÁRIO · EVOLUÇÃO EM TELA ÚNICA</p>
          <h1>{patient.full_name}</h1>
          <p>
            {patient.phone || "Sem telefone"} · Alergias:{" "}
            {patient.allergies || "não informadas"} · Medicações:{" "}
            {patient.current_medications || "não informadas"}
          </p>
          <p className="record-alerts">
            Gestação:{" "}
            {patient.is_pregnant === true
              ? "Sim"
              : patient.is_pregnant === false
                ? "Não"
                : "não informada"}{" "}
            · Isotretinoína:{" "}
            {patient.isotretinoin_use === true
              ? "Sim"
              : patient.isotretinoin_use === false
                ? "Não"
                : "não informado"}{" "}
            · Fitzpatrick: {patient.fototipo || "não informado"} · Glogau:{" "}
            {patient.glogau || "não informado"}
          </p>
        </div>
        <button className="outline" onClick={newNote}>
          <Plus size={15} /> Nova evolução
        </button>
      </div>
      <div className="record-layout">
        <main className="record-main">
          {canUseAI && (
            <AudioConsultation
              key={patient.id}
              patientId={patient.id}
              onImport={importAi}
              onSaveAudio={saveAudio}
            />
          )}
          {selected && audioByEncounter[selected] && (
            <div className="transcript-preview">
              <strong>Áudio privado da consulta</strong>
              <audio
                controls
                preload="metadata"
                src={audioByEncounter[selected].url}
              />
            </div>
          )}
          {aiTranscript && (
            <details className="transcript-preview">
              <summary>
                Conferir transcrição literal (temporária; não salva
                automaticamente)
              </summary>
              <p>{aiTranscript}</p>
            </details>
          )}
          <form
            className="card clinical-form"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (readOnly) return;
              if (timer.current) window.clearTimeout(timer.current);
              timer.current = undefined;
              void persist(formRef.current);
            }}
          >
            <div className="record-header">
              <div>
                <p className="eyebrow">
                  {selected ? "EVOLUÇÃO EXISTENTE" : "NOVA EVOLUÇÃO"}
                </p>
                <h2>Anamnese, exame, hipóteses e conduta</h2>
              </div>
              <span className="save-indicator">
                <i className={saving ? "busy" : ""} />
                {saveState}
              </span>
            </div>
            <div className="record-tabs">
              <button type="button" className="selected">
                Consulta
              </button>
              <button
                type="button"
                onClick={() => void navigateAfterSave("photos")}
              >
                Fotos clínicas
              </button>
              <button
                type="button"
                onClick={() => void navigateAfterSave("lesions")}
              >
                Mapa corporal
              </button>
              <button
                type="button"
                onClick={() => void navigateAfterSave("prescription")}
              >
                Prescrição
              </button>
              <button
                type="button"
                onClick={() => void navigateAfterSave("exams")}
              >
                Anexos
              </button>
            </div>
            {readOnly && (
              <p className="record-alerts" role="note">
                Evolução assinada e protegida contra alteração. Use “Criar
                adendo” para registrar correções sem substituir o original.
              </p>
            )}
            {selectedStatus === "draft" && selected && (
              <p className="record-alerts" role="note">
                Rascunho em edição · ainda não assinado.
              </p>
            )}
            <fieldset className="record-fields" disabled={readOnly || saving}>
              <label>
                Queixa principal
                <textarea
                  value={form.chief_complaint}
                  onChange={e => change("chief_complaint", e.target.value)}
                />
              </label>
              <label>
                História da doença / anamnese
                <textarea
                  value={form.history}
                  onChange={e => change("history", e.target.value)}
                />
              </label>
              <label>
                Hábitos e rotina
                <textarea
                  value={form.habits_and_routine}
                  onChange={e => change("habits_and_routine", e.target.value)}
                  placeholder="Ex.: exposição solar, cuidados, sono, trabalho, rotina referida pela paciente"
                />
              </label>
              <label>
                Medicamentos mencionados nesta consulta
                <textarea
                  value={form.medications_mentioned}
                  onChange={e =>
                    change("medications_mentioned", e.target.value)
                  }
                  placeholder="Relato da consulta; não altera a ficha de medicamentos"
                />
              </label>
              <label>
                Alergias mencionadas nesta consulta
                <textarea
                  value={form.allergies_mentioned}
                  onChange={e => change("allergies_mentioned", e.target.value)}
                  placeholder="Relato da consulta; não atualiza alergias da ficha"
                />
              </label>
              <label>
                Exame dermatológico estruturado
                <textarea
                  value={form.physical_exam}
                  onChange={e => change("physical_exam", e.target.value)}
                  placeholder="Localização, distribuição, morfologia, cor, superfície e dimensões observadas"
                />
              </label>
              <label>
                Dermatoscopia
                <textarea
                  value={form.dermoscopic_exam}
                  onChange={e => change("dermoscopic_exam", e.target.value)}
                />
              </label>
              <label>
                Hipóteses mencionadas / impressão diagnóstica
                <textarea
                  value={form.assessment}
                  onChange={e => change("assessment", e.target.value)}
                />
              </label>
              <label>
                Conduta e orientações
                <textarea
                  value={form.plan}
                  onChange={e => change("plan", e.target.value)}
                />
              </label>
              <label>
                Fototipo de Fitzpatrick
                <input
                  value={form.fototipo}
                  onChange={e => change("fototipo", e.target.value)}
                  placeholder="I–VI / não informado"
                />
              </label>
              <label>
                Topografia
                <input
                  value={form.topography}
                  onChange={e => change("topography", e.target.value)}
                />
              </label>
              <label>
                Descrição das lesões
                <textarea
                  value={form.lesion_description}
                  onChange={e => change("lesion_description", e.target.value)}
                />
              </label>
            </fieldset>
            {aiSource && (
              <label className="ai-review-check">
                <input
                  type="checkbox"
                  checked={aiReviewed}
                  disabled={readOnly}
                  onChange={e => setAiReviewed(e.target.checked)}
                />{" "}
                Revisei e corrigi pessoalmente todos os campos deste rascunho
                assistido por IA.
              </label>
            )}
            {message && (
              <p role="status" className="form-message">
                {message}
              </p>
            )}
            <div className="record-actions">
              {readOnly ? (
                <button
                  type="button"
                  className="primary"
                  onClick={newAmendment}
                >
                  <Plus size={15} /> Criar adendo desta evolução
                </button>
              ) : (
                <>
                  <button type="submit" className="outline" disabled={saving}>
                    <Save size={15} /> Salvar rascunho
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={saving || Boolean(aiSource && !aiReviewed)}
                    onClick={() => void signNote()}
                  >
                    <Check size={15} /> Finalizar e assinar
                  </button>
                </>
              )}
            </div>
          </form>
        </main>
        <aside className="record-history card">
          <div className="history-title">
            <div>
              <p className="eyebrow">HISTÓRICO</p>
              <h2>{items.length} evolução(ões)</h2>
            </div>
            <ClipboardList size={20} />
          </div>
          {items.map(item => (
            <div key={item.id}>
              <button
                type="button"
                className={`history-item ${selected === item.id ? "active" : ""}`}
                onClick={() => void openNote(item)}
              >
                <time>{stamp(item.created_at)}</time>
                <b>{item.chief_complaint || "Evolução sem queixa descrita"}</b>
                <span>
                  {item.status === "signed" ? "Assinada" : "Rascunho"}
                  {item.parent_encounter_id ? " · Adendo" : ""}
                  {item.ai_draft_source ? " · IA revisada" : ""}
                  {audioByEncounter[item.id] ? " · Áudio privado" : ""}
                </span>
              </button>
              {audioByEncounter[item.id] && (
                <>
                  <audio
                    className="history-audio"
                    controls
                    preload="none"
                    src={audioByEncounter[item.id].url}
                    aria-label={`Áudio da evolução de ${stamp(item.created_at)}`}
                  />
                  {canUseAI && (
                    <button
                      className="outline"
                      type="button"
                      onClick={() => void deleteAudio(item.id)}
                    >
                      Excluir áudio privado
                    </button>
                  )}
                </>
              )}
              {(role === "owner" || item.professional_id === currentUserId) && (
                <button
                  className="outline"
                  type="button"
                  disabled={canceling || saving}
                  aria-label={`${item.status === "signed" ? "Cancelar" : "Remover"} evolução de ${stamp(item.created_at)}`}
                  onClick={() => setPendingCancel(item)}
                >
                  <X size={14} />{" "}
                  {item.status === "signed"
                    ? "Cancelar evolução"
                    : "Remover rascunho"}
                </button>
              )}
            </div>
          ))}
          {!items.length && (
            <p className="module-empty">
              O histórico do paciente aparecerá aqui.
            </p>
          )}
        </aside>
      </div>
      {pendingCancel && (
        <div className="record-confirm-backdrop">
          <section
            className="record-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-encounter-title"
            aria-describedby="cancel-encounter-description"
          >
            <h2 id="cancel-encounter-title">
              {pendingCancel.status === "signed"
                ? "Cancelar evolução assinada?"
                : "Remover rascunho do prontuário ativo?"}
            </h2>
            <p id="cancel-encounter-description">
              {pendingCancel.status === "signed"
                ? "A evolução sairá da lista ativa, mas o conteúdo assinado, a data da assinatura e os adendos permanecerão intactos no histórico de auditoria."
                : "O rascunho sairá da lista ativa. O registro será marcado como cancelado para auditoria; nenhum dado será apagado."}
            </p>
            <div className="record-confirm-actions">
              <button
                className="outline"
                type="button"
                autoFocus
                disabled={canceling}
                onClick={() => setPendingCancel(null)}
              >
                Manter evolução
              </button>
              <button
                className="primary"
                type="button"
                disabled={canceling || saving}
                onClick={() => void cancelEncounter(pendingCancel)}
              >
                {canceling ? "Cancelando…" : "Confirmar cancelamento"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const MAX_RECORDING_BYTES = 24_000_000;

function AudioConsultation({
  patientId,
  onImport,
  onSaveAudio,
}: {
  patientId: string;
  onImport: (result: AiResult, patientId: string) => Promise<void> | void;
  onSaveAudio: (blob: Blob, patientId: string) => Promise<string>;
}) {
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recordedBytes = useRef(0);
  const sizeLimitReached = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const disposed = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const [pendingAudio, setPendingAudio] = useState<{
    blob: Blob;
    result: AiResult;
    url: string;
  } | null>(null);
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      requestController.current?.abort();
      if (timer.current) window.clearInterval(timer.current);
      if (recorder.current?.state === "recording") {
        recorder.current.ondataavailable = null;
        recorder.current.onstop = null;
        recorder.current.stop();
      }
      chunks.current = [];
      recordedBytes.current = 0;
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  async function transcribe(blob: Blob, reachedSizeLimit = false) {
    if (!consent || disposed.current) {
      setError(
        "Confirme novamente o consentimento da paciente antes de enviar."
      );
      return;
    }
    setProcessing(true);
    setError("");
    if (reachedSizeLimit)
      setWarning(
        "O limite de tamanho da API foi atingido; o trecho capturado será transcrito."
      );
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (sessionError || !token)
        throw new Error("Sessão expirada. Entre novamente.");
      const body = new FormData();
      body.append("patient_id", patientId);
      const extension = blob.type.includes("mp4")
        ? "m4a"
        : blob.type.includes("ogg")
          ? "ogg"
          : "webm";
      body.append("audio", blob, `consulta.${extension}`);
      requestController.current = new AbortController();
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Audio-Consent": "granted",
        },
        body,
        cache: "no-store",
        signal: requestController.current.signal,
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "A transcrição falhou.");
      if (!disposed.current) {
        const typedResult = result as AiResult;
        setPendingAudio({
          blob,
          result: typedResult,
          url: URL.createObjectURL(blob),
        });
      }
    } catch (e) {
      if (!disposed.current)
        setError(
          e instanceof Error ? e.message : "Não foi possível processar o áudio."
        );
    } finally {
      requestController.current = null;
      if (!disposed.current) setProcessing(false);
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
    }
  }
  async function start() {
    if (!consent) {
      setError("Confirme o consentimento antes de gravar.");
      return;
    }
    setError("");
    setWarning("");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        "Este navegador não permite gravação de áudio. Você pode digitar a evolução normalmente."
      );
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      if (disposed.current) {
        stream.current.getTracks().forEach(track => track.stop());
        stream.current = null;
        return;
      }
      const preferred = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/webm",
      ].find(t => MediaRecorder.isTypeSupported(t));
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 64_000,
      };
      if (preferred) recorderOptions.mimeType = preferred;
      recorder.current = new MediaRecorder(stream.current, recorderOptions);
      chunks.current = [];
      recordedBytes.current = 0;
      sizeLimitReached.current = false;
      recorder.current.ondataavailable = e => {
        if (!e.data.size) return;
        if (recordedBytes.current + e.data.size > MAX_RECORDING_BYTES) {
          sizeLimitReached.current = true;
          setWarning(
            "Limite de tamanho da API atingido. O trecho já capturado será transcrito."
          );
          setRecording(false);
          if (timer.current) window.clearInterval(timer.current);
          if (recorder.current?.state === "recording") recorder.current.stop();
          return;
        }
        chunks.current.push(e.data);
        recordedBytes.current += e.data.size;
      };
      recorder.current.onstop = () => {
        const blob = new Blob(chunks.current, {
          type: recorder.current?.mimeType || "audio/webm",
        });
        chunks.current = [];
        if (blob.size) void transcribe(blob, sizeLimitReached.current);
      };
      recorder.current.start(1000);
      setRecording(true);
      setSeconds(0);
      timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Permita o acesso ao microfone para gravar a consulta."
      );
      stream.current?.getTracks().forEach(track => track.stop());
    }
  }
  function stop() {
    if (timer.current) window.clearInterval(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
    setRecording(false);
  }
  return (
    <section className="audio-consult card">
      <div>
        <p className="eyebrow">IA DE CONSULTA · RASCUNHO PARA REVISÃO</p>
        <h2>
          <Sparkles size={18} /> Ouvir e organizar a consulta
        </h2>
        <p>
          O áudio é enviado ao provedor de IA para transcrição e organização.
          Depois, você decide se deseja manter uma cópia privada para ouvir
          junto da evolução, importar sem armazenar ou descartar a gravação.
        </p>
      </div>
      <label className="audio-consent">
        <input
          type="checkbox"
          checked={consent}
          disabled={recording || processing}
          onChange={e => setConsent(e.target.checked)}
        />{" "}
        Confirmo que a paciente foi informada e autorizou a gravação e o
        processamento do áudio pelo serviço de IA para preparar um rascunho
        clínico.
      </label>
      <div className="audio-controls">
        {!recording ? (
          <button
            className="primary"
            disabled={processing}
            onClick={() => void start()}
          >
            <Mic size={16} />
            {processing ? "Processando…" : "Iniciar gravação"}
          </button>
        ) : (
          <button className="recording-button" onClick={stop}>
            <CircleStop size={16} /> Parar e transcrever ·{" "}
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </button>
        )}
        <span>Sem limite fixo de tempo · máximo de arquivo 24 MB</span>
      </div>
      {error && (
        <p role="alert" className="form-message">
          {error}
        </p>
      )}
      {warning && (
        <p role="status" className="form-message">
          {warning}
        </p>
      )}
      {processing && (
        <p className="module-muted">Transcrevendo e organizando. Aguarde.</p>
      )}
      {pendingAudio && !processing && (
        <div className="transcript-preview audio-decision">
          <strong>Transcrição concluída e organizada pela IA</strong>
          <h3>O que foi falado</h3>
          <p className="transcript-text">{pendingAudio.result.transcript}</p>
          <h3>Consulta organizada pela IA</h3>
          <div className="ai-draft-preview">
            {Object.entries(pendingAudio.result.draft).map(([key, value]) => (
              <div key={key}>
                <b>
                  {{
                    queixa_principal: "Queixa principal",
                    historia: "História / anamnese",
                    habitos_e_rotina: "Hábitos e rotina",
                    exame_dermatologico: "Exame dermatológico",
                    dermatoscopia: "Dermatoscopia",
                    hipoteses_mencionadas: "Hipóteses mencionadas",
                    conduta_mencionada: "Conduta mencionada",
                    medicamentos_mencionados: "Medicamentos mencionados",
                    alergias_mencionadas: "Alergias mencionadas",
                    revisao_medica: "Revisão médica",
                  }[key] || key}
                </b>
                <span>{value || "Não mencionado no áudio."}</span>
              </div>
            ))}
          </div>
          <strong>O que deseja fazer com o áudio?</strong>
          <audio controls preload="metadata" src={pendingAudio.url} />
          <div className="record-actions">
            <button
              className="primary"
              onClick={async () => {
                try {
                  const id = await onSaveAudio(pendingAudio.blob, patientId);
                  URL.revokeObjectURL(pendingAudio.url);
                  setPendingAudio(null);
                  await onImport(
                    { ...pendingAudio.result, audio_attachment_id: id },
                    patientId
                  );
                } catch (e) {
                  setError(
                    e instanceof Error
                      ? e.message
                      : "Não foi possível salvar o áudio privado."
                  );
                }
              }}
            >
              Salvar áudio privado e importar
            </button>
            <button
              className="outline"
              onClick={async () => {
                URL.revokeObjectURL(pendingAudio.url);
                const result = pendingAudio.result;
                setPendingAudio(null);
                await onImport(result, patientId);
              }}
            >
              Importar transcrição e excluir áudio
            </button>
            <button
              className="outline"
              onClick={() => {
                URL.revokeObjectURL(pendingAudio.url);
                setPendingAudio(null);
              }}
            >
              Descartar áudio
            </button>
          </div>
        </div>
      )}
      <small className="audio-note">
        <AlertTriangle size={13} /> Não registre conteúdo antes do
        consentimento. A IA pode errar a transcrição; confira o áudio e cada
        campo clínico.
      </small>
    </section>
  );
}
