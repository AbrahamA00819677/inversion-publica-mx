# ¿Hacia dónde va la inversión pública en México?

Dashboard interactivo estático (HTML + CSS + JavaScript) para explorar la **Cartera de Programas y Proyectos de Inversión (PPI)** del Gobierno Federal de México a partir de los datos abiertos oficiales de la **SHCP (Transparencia Presupuestaria — Obra Pública Abierta, Consolidado 3T 2026)**.

## ¿Qué permite explorar?

- **Mapa interactivo de las 32 entidades federativas:** cambia en tiempo real entre *Inversión total programada*, *Monto ejercido*, *Número de proyectos* y *Avance físico promedio (%)*.
- **Detalle por estado y por ramo:** haz clic en cualquier entidad del mapa (o en una barra del gráfico de ramos) para inspeccionar sus sectores predominantes y obras más grandes.
- **Separación contable transparente:** los proyectos de cobertura *Nacional*, *Multi-estatal* y *Sin entidad asignada* se muestran en un panel explícito aparte para no duplicar montos ni distorsionar el mapa.
- **Buscador de proyectos:** filtra y busca entre los **2,746 proyectos únicos** (consolidados por `CVE_CARTERA` a partir de las 2,825 filas del archivo oficial para evitar doble conteo entre Unidades Responsables) por nombre, clave de cartera, ramo o entidad.

## Cómo ejecutarlo localmente

Como es una aplicación 100 % estática sin dependencias de compilación, basta servir la carpeta con Python:

```bash
python3 -m http.server 8000
```

y abrir `http://localhost:8000` en tu navegador.

## Cómo publicarlo en GitHub Pages

1. Sube el contenido de esta carpeta a un repositorio público de GitHub (con `index.html` en la raíz).
2. En GitHub, ve a **Settings → Pages → Build and deployment → Source** y elige **Deploy from a branch** (`main` / `/ (root)`).
3. Todas las rutas de datos (`./data/mexico_states.geojson` y `./data/opa_projects.json`) son relativas, por lo que funciona directo en `https://<tu-usuario>.github.io/<tu-repo>/` sin pasos de build ni costo (`$0`).

## Fuente oficial de datos

- **SHCP — Transparencia Presupuestaria:** [Obra Pública Abierta](https://www.transparenciapresupuestaria.gob.mx/Obra-Publica-Abierta) (`ConsolidadoOPA3erTrimestre2026.csv`).
- **Cartografía estatal:** GeoJSON de las 32 entidades federativas de México (`data/mexico_states.geojson`).
