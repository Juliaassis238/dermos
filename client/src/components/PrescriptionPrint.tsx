import { createPortal } from "react-dom";
import type { Patient } from "@/lib/patients";
import "./PrescriptionPrint.css";

export type PrescriptionType = "simple" | "special_control";

export type PrescriptionItem = {
  medication: string;
  concentration: string;
  pharmaceutical_form: string;
  quantity: string;
  dosage: string;
  duration: string;
  instructions: string;
};

const logo = `${import.meta.env.BASE_URL}mariana-gil-logo.webp`;

function issueDate() {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}

function PrescriptionCopy({
  patient,
  prescriptionType,
  items,
  patientAddress,
  patientDocument,
  copyIndex,
}: {
  patient: Patient;
  prescriptionType: PrescriptionType;
  items: PrescriptionItem[];
  patientAddress: string;
  patientDocument: string;
  copyIndex: 0 | 1;
}) {
  const isRce = prescriptionType === "special_control";
  const cpfLast4 = patient.cpf_last4?.replace(/\D/g, "").slice(-4);
  const copyLabel = isRce
    ? copyIndex === 0
      ? "1ª via — Retenção pela Farmácia"
      : "2ª via — Paciente"
    : copyIndex === 0
      ? "1ª via — Farmácia"
      : "2ª via — Paciente";

  return (
    <article
      className={`prescription-copy${isRce ? " prescription-copy-rce" : ""}`}
      aria-label={copyLabel}
    >
      <header className="prescription-print-header">
        <div className="prescription-print-brand">
          <img src={logo} alt="" />
          <span>
            <strong>MARIANA GIL</strong>
            <small>DERMATOLOGISTA</small>
          </span>
        </div>
        <p>CRM-SP 218192&nbsp; | &nbsp;RQE 124651</p>
      </header>

      <div className="prescription-print-identification">
        <section className="prescription-print-box prescription-print-emitter">
          <h2>IDENTIFICAÇÃO DO EMITENTE</h2>
          <dl>
            <div>
              <dt>Profissional:</dt>
              <dd>Mariana Gil Furlanetti — CRM 218192/SP</dd>
            </div>
            <div>
              <dt>Especialidade:</dt>
              <dd>Dermatologia — RQE 124651</dd>
            </div>
            <div>
              <dt>Endereço:</dt>
              <dd>
                Avenida Paulista, 1048 — 18º andar — Bela Vista — São Paulo/SP
              </dd>
            </div>
            <div>
              <dt>Telefone:</dt>
              <dd>(11) 3192-3843 / 4560-6649</dd>
            </div>
          </dl>
        </section>

        <aside className="prescription-print-issue">
          <h1>{isRce ? "RECEITA DE CONTROLE ESPECIAL" : "RECEITA MÉDICA"}</h1>
          <p className="prescription-print-copy-label">{copyLabel}</p>
          <p className="prescription-print-date">
            <strong>DATA:</strong> {issueDate()}
          </p>
        </aside>
      </div>

      <section className="prescription-print-box prescription-print-patient">
        <h2>IDENTIFICAÇÃO DO PACIENTE</h2>
        <dl>
          <div className="prescription-print-wide">
            <dt>Nome completo:</dt>
            <dd>{patient.full_name}</dd>
          </div>
          {isRce ? (
            <>
              <div className="prescription-print-wide">
                <dt>Endereço completo:</dt>
                <dd>{patientAddress}</dd>
              </div>
              <div className="prescription-print-wide">
                <dt>CPF/passaporte:</dt>
                <dd>{patientDocument}</dd>
              </div>
            </>
          ) : (
            <>
              {cpfLast4 && (
                <div>
                  <dt>CPF:</dt>
                  <dd>***.***.***-{cpfLast4}</dd>
                </div>
              )}
              {patient.phone && (
                <div>
                  <dt>Telefone:</dt>
                  <dd>{patient.phone}</dd>
                </div>
              )}
            </>
          )}
        </dl>
      </section>

      <section className="prescription-print-medications">
        <h2>PRESCRIÇÃO</h2>
        {items.map((item, index) => (
          <article className="prescription-print-medication" key={index}>
            <div className="prescription-print-medication-heading">
              <span>{index + 1}.</span>
              <strong>
                {item.medication}
                {item.concentration ? ` — ${item.concentration}` : ""}
              </strong>
              {item.quantity && (
                <>
                  <span className="prescription-print-leader" />
                  <span className="prescription-print-quantity">
                    {item.quantity}
                  </span>
                </>
              )}
            </div>
            {item.pharmaceutical_form && (
              <p className="prescription-print-detail">
                Forma farmacêutica: {item.pharmaceutical_form}
              </p>
            )}
            <p className="prescription-print-dosage">
              <strong>Posologia:</strong> {item.dosage}
            </p>
            {item.duration && (
              <p className="prescription-print-detail">
                <strong>Duração:</strong> {item.duration}
              </p>
            )}
            {item.instructions && (
              <p className="prescription-print-detail">
                <strong>Instruções:</strong> {item.instructions}
              </p>
            )}
          </article>
        ))}
      </section>

      {isRce && (
        <p className="prescription-print-buyer-note">
          Identificação do comprador e dados da dispensação podem ser
          registrados pela farmácia no momento da dispensação.
        </p>
      )}

      <section className="prescription-print-signature">
        <p>São Paulo/SP, {issueDate()}. Data de impressão do receituário.</p>
        <span />
        <strong>IDENTIFICAÇÃO E ASSINATURA MANUAL DO(A) PRESCRITOR(A)</strong>
      </section>

      <footer className="prescription-print-footer">
        <p>Avenida Paulista, 1048 — 18º andar — Bela Vista — São Paulo/SP</p>
        <p>Contatos: (11) 3192-3843 / 4560-6649</p>
        <p>mariana.gilfurlanetti@gmail.com</p>
        <p>Instagram: @marianagil_dermato</p>
      </footer>
    </article>
  );
}

export function PrescriptionPrint({
  patient,
  prescriptionType,
  items,
  patientAddress,
  patientDocument,
  previewOpen,
  onClosePreview,
  onPrint,
}: {
  patient: Patient;
  prescriptionType: PrescriptionType;
  items: PrescriptionItem[];
  patientAddress: string;
  patientDocument: string;
  previewOpen: boolean;
  onClosePreview: () => void;
  onPrint: () => void;
}) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`prescription-print-root${previewOpen ? " is-preview-open" : ""}`}
      aria-label="Prévia para impressão"
    >
      {previewOpen && (
        <div className="prescription-preview-toolbar">
          <div>
            <strong>Prévia da receita</strong>
            <span>
              Confira as duas vias antes de imprimir ou salvar em PDF.
            </span>
          </div>
          <button type="button" className="outline" onClick={onClosePreview}>
            Fechar
          </button>
          <button type="button" className="primary" onClick={onPrint}>
            Imprimir / Salvar como PDF
          </button>
          <small className="prescription-preview-help">
            No computador, escolha “Salvar como PDF” na janela de impressão. No
            iPhone/iPad, use Compartilhar e “Salvar em Arquivos”; no Android,
            abra o menu de impressão do navegador e escolha “Salvar como PDF”.
            Os nomes das opções podem variar conforme o navegador.
          </small>
        </div>
      )}
      {([0, 1] as const).map(copyIndex => (
        <PrescriptionCopy
          key={copyIndex}
          patient={patient}
          prescriptionType={prescriptionType}
          items={items}
          patientAddress={patientAddress}
          patientDocument={patientDocument}
          copyIndex={copyIndex}
        />
      ))}
    </div>,
    document.body
  );
}
