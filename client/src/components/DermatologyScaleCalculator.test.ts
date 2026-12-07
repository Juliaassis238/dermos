import { describe, expect, it } from "vitest";
import { calculateDermatologyScore } from "./DermatologyScaleCalculator";

describe("fórmulas dermatológicas (apenas entradas sintéticas)", () => {
  it("atinge os limites publicados de EASI sem inferir campos ausentes", () => {
    const inputs: Record<string, string> = { age_group: "8plus" };
    for (const region of ["head", "arms", "trunk", "legs"]) {
      inputs[`${region}_area`] = "6";
      for (let signal = 0; signal < 4; signal++)
        inputs[`${region}_s${signal}`] = "3";
    }
    expect(calculateDermatologyScore("EASI", inputs)).toBe(72);
    expect(
      calculateDermatologyScore("EASI", { age_group: "8plus" })
    ).toBeNull();
  });

  it("atinge 103 no SCORAD integral, com todos os componentes fornecidos", () => {
    const inputs: Record<string, string> = {
      scorad_area: "100",
      scorad_itch: "10",
      scorad_sleep: "10",
    };
    for (let signal = 0; signal < 6; signal++)
      inputs[`scorad_s${signal}`] = "3";
    expect(calculateDermatologyScore("SCORAD", inputs)).toBe(103);
  });

  it("calcula SALT por pesos regionais e PASI em sua faixa de 0 a 72", () => {
    expect(
      calculateDermatologyScore("SALT", {
        salt_top: "100",
        salt_right: "100",
        salt_left: "100",
        salt_back: "100",
      })
    ).toBe(100);
    const inputs: Record<string, string> = {};
    for (const region of ["head", "arms", "trunk", "legs"]) {
      inputs[`${region}_area`] = "6";
      for (let signal = 0; signal < 3; signal++)
        inputs[`${region}_s${signal}`] = "4";
    }
    expect(calculateDermatologyScore("PASI", inputs)).toBe(72);
  });

  it("não calcula DLQI fora da faixa etária indicada", () => {
    expect(
      calculateDermatologyScore("DLQI", {
        dlqi_age: "underage",
        dlqi_total: "0",
      })
    ).toBeNull();
  });

  it("rejeita valores fora do intervalo ou incrementos do instrumento", () => {
    expect(
      calculateDermatologyScore("SALT", {
        salt_top: "100.1",
        salt_right: "0",
        salt_left: "0",
        salt_back: "0",
      })
    ).toBeNull();
    const scorad: Record<string, string> = {
      scorad_area: "50",
      scorad_itch: "1.5",
      scorad_sleep: "0",
    };
    for (let signal = 0; signal < 6; signal++)
      scorad[`scorad_s${signal}`] = "0";
    expect(calculateDermatologyScore("SCORAD", scorad)).toBeNull();
  });

  it("registra Sinclair como estágio ordinal romano I–V, não como porcentagem", () => {
    expect(calculateDermatologyScore("Sinclair", { sinclair_stage: "4" })).toBe(
      4
    );
    expect(
      calculateDermatologyScore("Sinclair", { sinclair_stage: "6" })
    ).toBeNull();
  });
});
