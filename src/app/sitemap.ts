import type { MetadataRoute } from "next";
import { getParaSitemap } from "@/lib/catalog";
import { getTienda } from "@/lib/configuracion";
import { imgUrl } from "@/lib/format";
import { absoluta } from "@/lib/sitio";

// Se arma con el catálogo vigente (la copia guardada, sin despertar la base) en cada visita de Google.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [tienda, { productos, categorias, modelos }] = await Promise.all([getTienda(), getParaSitemap()]);

  return [
    { url: absoluta("/"), changeFrequency: "daily", priority: 1 },
    ...categorias.map((c) => ({ url: absoluta(`/categoria/${c.slug}`), changeFrequency: "daily" as const, priority: 0.8 })),
    ...modelos.flatMap((m) => [
      { url: absoluta(`/modelo/${m.slug}`), changeFrequency: "weekly" as const, priority: 0.6 },
      ...m.variantes.map((v) => ({
        url: absoluta(`/modelo/${m.slug}/${v.slug}`),
        changeFrequency: "daily" as const,
        priority: 0.7,
      })),
    ]),
    ...productos.map((p) => ({
      url: absoluta(`/producto/${p.slug}`),
      lastModified: p.actualizadoEn,
      changeFrequency: "weekly" as const,
      priority: 0.9,
      images: p.imagenes.map((key) => absoluta(imgUrl(key))),
    })),
    ...(tienda.mostrarDisenador ? [{ url: absoluta("/personaliza"), changeFrequency: "monthly" as const, priority: 0.5 }] : []),
    { url: absoluta("/privacidad"), changeFrequency: "yearly", priority: 0.1 },
  ];
}
