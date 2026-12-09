# Momo Web

Versión web independiente, modular y sin compilación (*zero-build*) del lector y editor de Markdown **Momo**.

Diseñada como una aplicación efímera en el navegador:

- **Persistencia local en el navegador:** guarda apariencia, última carpeta/archivo abierto (vía handles locales en `IndexedDB` con File System Access API), carpeta del sidebar, modo (`preview`/`edit`), posición de lectura y borradores sin guardar en `localStorage`, sin enviar nada al servidor. Al recargar la página restaura la sesión automáticamente (o con un clic en `Reopen` si el navegador pide reconfirmar permiso).
- **Requiere conexión a internet:** verifica conectividad activa mediante sonda HTTP (`cache: 'no-store'`), carga librerías y tipografías desde CDN y no registra Service Workers ni caché offline. Si se pierde la conexión o se abre vía `file://`, bloquea la ejecución hasta volver a estar en línea.
- **Totalmente desacoplada de la app Android:** vive dentro de `momo_web/`. Borrar esta carpeta no afecta al proyecto Flutter y viceversa.

---

## Funcionalidades

- **Renderizado tipo VS Code:** `markdown-it` (CommonMark + GFM), `KaTeX` (`$...$`, `$$...$$`, `\begin{equation}`…), `highlight.js` (con Dart), diagramas `Mermaid` bajo demanda, alertas estilo GitHub y callouts de Obsidian (`> [!NOTE]`, `> [!warning] Título`, `info`, `tldr`, `todo`, `success`, `question`, `danger`, `bug`, etc.), notas al pie, checkboxes tocables, lightbox en imágenes locales/remotas, **puntero láser** en modo lectura (mouse o stylus, trazos rojos suaves que se desvanecen) y botón de copiar código.
- **Editor de Markdown crudo:** barra de formato (H1–H6, negrita, cursiva, código en línea, bloque de código con últimos 3 lenguajes, enlace, imagen, tarea), continuación automática de listas al pulsar `Enter`, historial `Undo`/`Redo`, resaltado sutil de sintaxis, guardado directo en carpeta (cuando el navegador otorga permiso via File System Access API) o descarga con `Save as`, y atajos de teclado (`Ctrl/Cmd + S, B, I, K, F, P, Z, Y, 0..6`).
- **Workspace local:** árbol de carpetas en barra lateral con refresco automático al volver a la pestaña y botón manual (File System Access API), **Quick Switcher** (`Open ▸ Find file…` o `Ctrl/Cmd + O`) para buscar archivos del workspace por nombre o letras en orden, `Add to workspace` para copiar archivos o carpetas externas a la carpeta actual, filtro instantáneo por nombre y búsqueda por contenido (`>= 3` caracteres), renombrar/borrar archivos (cuando hay permiso de escritura), enlaces relativos entre `.md` con historial `Back`, **Backlinks (`Linked from`)** al pie de la vista previa con las notas del workspace que enlazan a la nota abierta, imágenes relativas locales y Drag & Drop de carpetas o archivos.
- **Apariencia Momo:** 4 paletas (`Paper`, `Graphite`, `Beige`, `Dark`), 3 estilos de página (`Quiet Page`, `Reading Desk`, `Typewriter`), 5 fuentes (`System`, `Nunito`, `Noto Serif`, `Lato`, `Oxanium`), tamaño de texto (`80 %`–`160 %` desde `Theme`, independiente del zoom nativo del navegador) e impresión `Print/PDF` con márgenes de hoja.
- **Módulos opcionales desacoplados (PDF e Imágenes):** abre archivos `.pdf` y `.png`/`.jpg`/`.gif`/`.webp`/`.bmp`/`.svg`/`.avif` de la carpeta importada dentro de Momo con zoom, descarga y paletas Momo (`Original colors` / `Momo colors` en PDF).

---

## Estructura modular

```text
momo_web/
├── index.html                  # Shell HTML + CDN pinned + no-store meta
├── README.md                   # Esta guía
├── styles/
│   ├── tokens.css              # Variables CSS de paletas, tipografías y estilos
│   ├── chrome.css              # Shell, sidebar, barras, diálogos, bienvenida, gate offline
│   ├── editor.css              # Editor crudo sincronizado (backdrop + textarea)
│   └── preview.css             # Renderizado de documento + @media print
├── src/
│   ├── main.js                 # Punto de entrada y registro de visores opcionales
│   ├── config/
│   │   ├── themes.js           # Paletas, fuentes, estilos e idiomas
│   │   └── cdn.js              # URLs fijadas de CDN y cargador lazy
│   ├── core/
│   │   ├── online_guard.js     # Guardia estricta de conexión a internet
│   │   ├── handle_store.js     # Persistencia local de handles FS en IndexedDB
│   │   ├── storage.js          # Preferencias, sesión, posiciones y borradores en localStorage
│   │   ├── markdown_format.js  # Operaciones puras de formato Markdown
│   │   ├── editor_highlight.js # Resaltado sutil de sintaxis + marcas de búsqueda
│   │   ├── document_session.js # Estado del documento e historial Undo/Redo
│   │   └── workspace.js        # Lectura/escritura local en memoria (FS Access + fallback)
│   ├── preview/
│   │   ├── preview_engine.js   # Motor markdown-it + KaTeX + Mermaid + DOMPurify
│   │   └── laser_pointer.js    # Puntero láser SVG en modo lectura (mouse + stylus)
│   ├── features/
│   │   ├── document_viewer.js  # Contrato desacoplado para visores no-Markdown
│   │   ├── image_viewer/       # Módulo opcional de imágenes (borrable sin tocar el núcleo)
│   │   └── pdf_viewer/         # Módulo opcional de PDF (borrable sin tocar el núcleo)
│   └── ui/
│       ├── app.js              # Coordinador principal
│       ├── sidebar.js          # Árbol del workspace y búsqueda
│       ├── top_bar.js          # Barra superior y menú
│       ├── format_toolbar.js   # Barra de formato
│       ├── find_bar.js         # Búsqueda dentro del documento
│       ├── editor_view.js      # Vista del editor crudo
│       ├── dialogs.js          # Modales (Theme, About, Unsaved, Rename, Delete, Clear)
│       ├── toast.js            # Notificaciones flotantes
│       └── icons.js            # Íconos SVG inline
└── tests/                      # Tests unitarios nativos con node --test
```

---

## Cómo probarlo localmente

Al requerir módulos ES y origen HTTP/HTTPS (no `file://`), sírvelo con cualquier servidor estático:

```sh
cd momo_web
python3 -m http.server 8080
```

Luego abre `http://localhost:8080` en Chrome, Edge, Firefox o Safari (requiere conexión a internet para cargar las librerías y superar la sonda de conectividad).

## Cómo ejecutar los tests

No requiere `npm install` ni `node_modules` (usa `node:test` nativo de Node):

```sh
node --test momo_web/tests/*.test.js
```

## Despliegue en tu servidor / GitHub Pages

- **GitHub Pages (automático):** el repositorio incluye [.github/workflows/pages.yml](.github/workflows/pages.yml) y `.nojekyll`. Cada push a `main` ejecuta los tests y publica la app en:
  `https://dotdeivid.github.io/momo_web/`
- **Hosting propio:** sube únicamente el contenido de `momo_web/` (`index.html`, `styles/`, `src/`) a Cloudflare Pages, Netlify, Vercel o Nginx/Apache.

Para reforzar en producción que el navegador no sirva la app desde caché sin conexión, en servidores propios puedes configurar el encabezado HTTP:

```text
Cache-Control: no-store
```

## Cómo desacoplar / eliminar

- **Quitar solo el visor de PDF:** borra `momo_web/src/features/pdf_viewer/` y quita las dos líneas de `createPdfViewer` en `momo_web/src/main.js`.
- **Quitar toda la versión web:** borra la carpeta `momo_web/`. El proyecto Android en Flutter permanece intacto.
