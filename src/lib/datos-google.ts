import type { RegionCotizable } from "@/lib/envios";

/** Código ISO 3166-2 de cada región de Chile (lo que Google entiende en el envío). */
const ISO_REGION: Record<string, string> = {
  "Arica y Parinacota": "CL-AP",
  Tarapacá: "CL-TA",
  Antofagasta: "CL-AN",
  Atacama: "CL-AT",
  Coquimbo: "CL-CO",
  Valparaíso: "CL-VS",
  "Metropolitana de Santiago": "CL-RM",
  "Libertador General Bernardo O'Higgins": "CL-LI",
  Maule: "CL-ML",
  Ñuble: "CL-NB",
  Biobío: "CL-BI",
  "La Araucanía": "CL-AR",
  "Los Ríos": "CL-LR",
  "Los Lagos": "CL-LL",
  "Aysén del General Carlos Ibáñez del Campo": "CL-AI",
  "Magallanes y de la Antártica Chilena": "CL-MA",
};

/** "Pídela", "Pídelo", "Pídelas" o "Pídelos" según la primera palabra del nombre. */
function pidelo(nombre: string): string {
  const palabra = nombre.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const plural = palabra.endsWith("s");
  const femenino = (plural ? palabra.slice(0, -1) : palabra).endsWith("a");
  return `Píde${femenino ? "la" : "lo"}${plural ? "s" : ""}`;
}

/** Lista legible: "iPhone 15, iPhone 14 y iPhone 13"; si son más de 5, "… y N modelos más". */
function listaModelos(modelos: string[]): string {
  if (modelos.length > 5) return `${modelos.slice(0, 2).join(", ")} y ${modelos.length - 2} modelos más`;
  if (modelos.length === 1) return modelos[0];
  return `${modelos.slice(0, -1).join(", ")} y ${modelos.at(-1)}`;
}

/**
 * Descripción para Google cuando el producto no tiene una escrita en el admin.
 * Ej: "Carcasa Barbie para iPhone 16 Pro Max. Pídela por WhatsApp en Casemood. Envíos por Blue Express a todo Chile desde Maipú."
 */
export function descripcionAutomatica(o: { nombre: string; modelos: string[]; tienda: string; comunaOrigen: string }): string {
  const modelos = [...new Set(o.modelos)];
  const titulo = modelos.length ? `${o.nombre} para ${listaModelos(modelos)}` : o.nombre;
  return `${titulo}. ${pidelo(o.nombre)} por WhatsApp en ${o.tienda}. Envíos por Blue Express a todo Chile desde ${o.comunaOrigen}.`;
}

/** Costo de envío a domicilio (paquete XS) por región, en el formato de Google. Sin plazos de entrega. */
export function envioParaGoogle(regiones: RegionCotizable[]) {
  // Una entrada por tarifa, con todas las regiones que la comparten.
  const porTarifa = new Map<number, string[]>();
  for (const r of regiones) {
    const iso = ISO_REGION[r.nombre];
    if (!iso || !r.domicilio.XS) continue;
    porTarifa.set(r.domicilio.XS, [...(porTarifa.get(r.domicilio.XS) ?? []), iso]);
  }
  return [...porTarifa.entries()].map(([valor, isos]) => ({
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: valor, currency: "CLP" },
    shippingDestination: isos.map((addressRegion) => ({ "@type": "DefinedRegion", addressCountry: "CL", addressRegion })),
  }));
}
