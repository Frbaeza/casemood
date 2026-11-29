import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Sin caché incremental: las páginas son dinámicas (ver next.config.ts). Para no consultar la base
// en cada visita, el catálogo se lee de una copia guardada en R2 (src/lib/catalogo-guardado.ts).
export default defineCloudflareConfig({});
