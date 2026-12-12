"""Transforma ConsolidadoOPA3erTrimestre2026.csv (SHCP) en JSON ligero para el dashboard web.

Consolida estrictamente por CVE_CARTERA para evitar doble conteo:
- MONTO_TOTAL_INVERSION: se toma `max` por clave de cartera (SHCP repite el monto total
  del proyecto en cada fila cuando un mismo proyecto se ejecuta vía varias Unidades Responsables).
- APROBADO / MODIFICADO / EJERCIDO: se suma por clave de cartera (cada UR reporta su tramo).
- AVANCE_FISICO: promedio ponderado por EJERCIDO (o promedio simple si EJERCIDO == 0)
  excluyendo valores fuera de [0, 100].

Uso:
    .venv/bin/python apps/inversion-publica-mx/scripts/build_data.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
RAW_CSV = ROOT / "data" / "raw" / "shcp_opa" / "ConsolidadoOPA3erTrimestre2026.csv"
OUT_JSON = ROOT / "apps" / "inversion-publica-mx" / "data" / "opa_projects.json"

STATE_ID_TO_GEOJSON_NAME: dict[int, str] = {
    1: "Aguascalientes",
    2: "Baja California",
    3: "Baja California Sur",
    4: "Campeche",
    5: "Coahuila",
    6: "Colima",
    7: "Chiapas",
    8: "Chihuahua",
    9: "Ciudad de México",
    10: "Durango",
    11: "Guanajuato",
    12: "Guerrero",
    13: "Hidalgo",
    14: "Jalisco",
    15: "México",
    16: "Michoacán",
    17: "Morelos",
    18: "Nayarit",
    19: "Nuevo León",
    20: "Oaxaca",
    21: "Puebla",
    22: "Querétaro",
    23: "Quintana Roo",
    24: "San Luis Potosí",
    25: "Sinaloa",
    26: "Sonora",
    27: "Tabasco",
    28: "Tamaulipas",
    29: "Tlaxcala",
    30: "Veracruz",
    31: "Yucatán",
    32: "Zacatecas",
}

CANONICAL_RAMO_BY_ID: dict[int, str] = {
    4: "Gobernación",
    5: "Relaciones Exteriores",
    6: "Hacienda (SHCP)",
    7: "Defensa Nacional (SEDENA)",
    8: "Agricultura (SADER)",
    9: "Infraestructura y Transportes (SICT)",
    10: "Economía",
    11: "Educación Pública (SEP)",
    12: "Salud",
    13: "Marina (SEMAR)",
    14: "Trabajo y Previsión Social",
    15: "Desarrollo Agrario (SEDATU)",
    16: "Medio Ambiente (SEMARNAT)",
    17: "Fiscalía / PGR",
    18: "Energía (SENER)",
    20: "Bienestar / Desarrollo Social",
    21: "Turismo",
    27: "Función Pública / Buen Gobierno",
    36: "Seguridad Pública (SSPC)",
    38: "Ciencia y Tecnología (SECIHTI)",
    47: "Entidades no Sectorizadas",
    48: "Cultura",
    50: "IMSS",
    51: "ISSSTE",
    52: "Pemex",
    53: "CFE",
}


def clean_str(val: object) -> str:
    if pd.isna(val):
        return ""
    s = str(val).replace("\xa0", " ").strip()
    return re.sub(r"\s+", " ", s)


def classify_geography(id_raw: object, name_raw: object) -> tuple[str, str | None, str]:
    if pd.isna(id_raw):
        return "sin_asignar", None, "Sin entidad asignada"
    s = clean_str(id_raw)
    if re.fullmatch(r"([1-9]|[12][0-9]|3[0-2])(\.0)?", s):
        code = int(float(s))
        geo_name = STATE_ID_TO_GEOJSON_NAME[code]
        return "estatal", geo_name, geo_name
    if s in ("35", "35.0"):
        return "nacional", None, "Nacional"
    if s in ("34", "34.0"):
        return "sin_asignar", None, "No distribuible geográficamente"
    if ";" in s or "," in s:
        return "multiestatal", None, clean_str(name_raw) or "Multi-estatal"
    return "sin_asignar", None, clean_str(name_raw) or "Sin entidad asignada"


def main() -> None:
    df = pd.read_csv(RAW_CSV, encoding="latin1", low_memory=False)
    for col in ("MONTO_TOTAL_INVERSION", "APROBADO", "MODIFICADO", "EJERCIDO", "AVANCE_FISICO", "ID_RAMO", "CICLO"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    df["cve_clean"] = df["CVE_CARTERA"].apply(lambda v: clean_str(v).lstrip("'").strip())

    records: list[dict[str, object]] = []
    for cve, grp in df.groupby("cve_clean", sort=False):
        first = grp.iloc[0]
        ramo_id = int(first["ID_RAMO"]) if pd.notna(first["ID_RAMO"]) else -1
        ramo_raw = clean_str(first["DESCRIPCION_RAMO"])
        ramo_name = CANONICAL_RAMO_BY_ID.get(ramo_id, ramo_raw or f"Ramo {ramo_id}")

        # Consolidación geográfica sin doble conteo cuando una clave tiene múltiples URs
        geos = [classify_geography(r["ID_ENTIDAD_FEDERATIVA"], r["ENTIDAD_FEDERATIVA"]) for _, r in grp.iterrows()]
        scopes = {g[0] for g in geos}
        states = {g[1] for g in geos if g[1] is not None}

        if len(states) == 1 and scopes == {"estatal"}:
            geo_scope, state_name, ent_label = "estatal", next(iter(states)), next(iter(states))
        elif "nacional" in scopes:
            geo_scope, state_name, ent_label = "nacional", None, "Nacional"
        elif "multiestatal" in scopes or len(states) > 1:
            geo_scope = "multiestatal"
            state_name = None
            ent_label = "; ".join(sorted(states)) if len(states) > 1 else geos[0][2]
        else:
            geo_scope, state_name, ent_label = geos[0]

        # Montos sin doble conteo: max en inversión total, sum en flujo anual/ejercido por UR
        mt_val = float(grp["MONTO_TOTAL_INVERSION"].max()) if grp["MONTO_TOTAL_INVERSION"].notna().any() else 0.0
        ap_val = float(grp["APROBADO"].fillna(0.0).sum())
        mo_val = float(grp["MODIFICADO"].fillna(0.0).sum())
        ej_val = float(grp["EJERCIDO"].fillna(0.0).sum())

        valid_av = grp[(grp["AVANCE_FISICO"] >= 0.0) & (grp["AVANCE_FISICO"] <= 100.0)]
        av_clean: float | None = None
        if len(valid_av) > 0:
            w = valid_av["EJERCIDO"].fillna(0.0)
            if float(w.sum()) > 0:
                av_clean = round(float((valid_av["AVANCE_FISICO"] * w).sum() / w.sum()), 2)
            else:
                av_clean = round(float(valid_av["AVANCE_FISICO"].mean()), 2)

        ciclo_max = int(grp["CICLO"].max()) if grp["CICLO"].notna().any() else None
        estatus = clean_str(first["ESTATUS_OPERACION"]) or "Sin estatus"
        tipo = clean_str(first["DESCRIPCION_TIPO_PPI_EQUIV"]) or "Otros"
        nom = clean_str(first["NOMBRE_PPI"])

        records.append(
            {
                "cve": cve,
                "nom": nom,
                "rid": ramo_id,
                "ramo": ramo_name,
                "tipo": tipo,
                "est": estatus,
                "ciclo": ciclo_max,
                "scope": geo_scope,
                "ent": state_name,
                "ent_lbl": ent_label,
                "mt": round(mt_val, 2),
                "ap": round(ap_val, 2),
                "mo": round(mo_val, 2),
                "ej": round(ej_val, 2),
                "av": av_clean,
            }
        )

    ramos_sorted = sorted(
        {r["ramo"] for r in records},
        key=lambda name: -sum(r["mt"] for r in records if r["ramo"] == name),
    )
    tipos_sorted = sorted(
        {r["tipo"] for r in records},
        key=lambda name: -sum(r["mt"] for r in records if r["tipo"] == name),
    )
    estatus_sorted = sorted(
        {r["est"] for r in records},
        key=lambda name: -sum(1 for r in records if r["est"] == name),
    )

    payload = {
        "meta": {
            "source": "SHCP — Transparencia Presupuestaria, Obra Pública Abierta (Consolidado 3T 2026)",
            "source_url": "https://www.transparenciapresupuestaria.gob.mx/Obra-Publica-Abierta",
            "n_projects": len(records),
            "n_raw_rows": int(len(df)),
            "ramos": ramos_sorted,
            "tipos": tipos_sorted,
            "estatus": estatus_sorted,
            "states": list(STATE_ID_TO_GEOJSON_NAME.values()),
        },
        "projects": records,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    mb = OUT_JSON.stat().st_size / (1024 * 1024)
    total_mt = sum(r["mt"] for r in records) / 1e12
    sict_mt = sum(r["mt"] for r in records if r["rid"] == 9) / 1e12
    print(f"Consolidated {len(df)} rows -> {len(records)} unique CVE_CARTERA -> {OUT_JSON} ({mb:.2f} MB)")
    print(f"  Total MT (deduplicated) = ${total_mt:.2f} B MXN | SICT MT = ${sict_mt:.2f} B MXN")


if __name__ == "__main__":
    main()
