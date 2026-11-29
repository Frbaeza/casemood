import { cache } from "react";
import { getEnv } from "@/lib/env";
// Import directo (sin la extensión de db.ts) para que leer la base no invalide la copia.
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Copia del catálogo público (productos activos, categorías, modelos, envíos y configuración)
 * guardada en R2. Las páginas de la tienda leen de aquí y no de la base de datos: así la base
 * (Neon cobra por el tiempo que está despierta) solo se usa cuando algo cambia, y no con cada
 * visita o robot.
 *
 * - Cualquier cambio en el admin a esas tablas invalida la copia (ver db.ts); la próxima visita
 *   la vuelve a armar desde la base.
 * - Cada copia de la app en Cloudflare la guarda en memoria y revisa cada pocos segundos si cambió.
 * - Si la base no responde, se sigue mostrando la última copia buena (la tienda no se cae).
 */

const CLAVE = "cache/catalogo.json";
const RESPALDO = "cache/catalogo-respaldo.json";
// Cada cuánto se revisa en R2 si la copia cambió (lo que tarda un cambio del admin en verse).
const REVISAR_CADA_MS = 10_000;
// Aunque nada cambie, se rearma cada tanto (por si un cambio no pasó por el admin, ej. un script).
const EDAD_MAXIMA_MS = 6 * 60 * 60 * 1000;

export type CatalogoGuardado = Awaited<ReturnType<typeof leerDeLaBase>>;
type Guardado = CatalogoGuardado & { armadoEn: number };

/** Todo lo que necesitan las páginas públicas, en pocas consultas. */
async function leerDeLaBase(db: PrismaClient) {
  const [configuracion, categorias, modelos, productos, regiones] = await Promise.all([
    db.configuracion.findUnique({ where: { id: 1 } }),
    db.categoria.findMany({
      orderBy: [{ orden: "asc" }, { nombre: "asc" }],
      select: { id: true, nombre: true, slug: true, orden: true, imagenKey: true },
    }),
    db.modelo.findMany({
      orderBy: [{ orden: "asc" }, { id: "asc" }],
      select: {
        id: true,
        nombre: true,
        slug: true,
        activo: true,
        variantes: {
          orderBy: [{ orden: "asc" }, { id: "asc" }],
          select: { id: true, nombre: true, slug: true, activo: true },
        },
      },
    }),
    // Solo los activos: los inactivos no se muestran en ninguna página pública.
    db.producto.findMany({
      where: { activo: true },
      orderBy: { id: "asc" },
      select: {
        id: true,
        nombre: true,
        slug: true,
        descripcion: true,
        precio: true,
        destacado: true,
        categoriaId: true,
        creadoEn: true,
        actualizadoEn: true,
        imagenes: { orderBy: { orden: "asc" }, select: { key: true } },
        variantes: { orderBy: { varianteId: "asc" }, select: { varianteId: true, disponible: true } },
      },
    }),
    db.regionEnvio.findMany({
      where: { zonaId: { not: null } },
      orderBy: [{ orden: "asc" }, { nombre: "asc" }],
      select: { id: true, nombre: true, zona: { select: { nombre: true, puntoXS: true, puntoS: true, domicilioXS: true, domicilioS: true } } },
    }),
  ]);
  return {
    configuracion: configuracion && { ...configuracion, actualizadoEn: configuracion.actualizadoEn.getTime() },
    categorias,
    modelos,
    productos: productos.map((p) => ({ ...p, imagenes: p.imagenes.map((i) => i.key), creadoEn: p.creadoEn.getTime(), actualizadoEn: p.actualizadoEn.getTime() })),
    regiones,
  };
}

async function armarDesdeLaBase(): Promise<Guardado> {
  const env = await getEnv();
  const db = new PrismaClient({ adapter: new PrismaNeon({ connectionString: env.DATABASE_URL }) });
  return { ...(await leerDeLaBase(db)), armadoEn: Date.now() };
}

// Copia en memoria de esta instancia de la app (se reutiliza entre visitas).
let enMemoria: { etag: string; datos: Guardado; revisadoEn: number } | null = null;

const esValida = (d: Partial<Guardado> & { invalido?: boolean }): d is Guardado =>
  !d.invalido && typeof d.armadoEn === "number" && Array.isArray(d.productos);

/** El catálogo vigente: de memoria, de R2 o, si cambió algo, rearmado desde la base. */
export const getCatalogoGuardado = cache(async (): Promise<Guardado> => {
  const ahora = Date.now();
  if (enMemoria && ahora - enMemoria.revisadoEn < REVISAR_CADA_MS) return enMemoria.datos;

  const env = await getEnv();
  const r2 = env.R2_IMAGES;
  // Última copia buena aunque esté vieja: se usa si la base no responde al rearmar.
  let anterior: Guardado | null = null;
  let obj: R2Object | null;
  try {
    // Primero solo se revisa si cambió (sin descargarla).
    obj = await r2.head(CLAVE);
    if (obj && enMemoria && obj.etag === enMemoria.etag) {
      enMemoria.revisadoEn = ahora;
      if (ahora - enMemoria.datos.armadoEn < EDAD_MAXIMA_MS) return enMemoria.datos;
      anterior = enMemoria.datos;
    } else if (obj) {
      const cuerpo = await r2.get(CLAVE);
      const datos = cuerpo ? ((await cuerpo.json()) as Partial<Guardado> & { invalido?: boolean }) : {};
      if (cuerpo && esValida(datos)) {
        if (ahora - datos.armadoEn < EDAD_MAXIMA_MS) {
          enMemoria = { etag: cuerpo.etag, datos, revisadoEn: ahora };
          return datos;
        }
        anterior = datos;
      }
    }
  } catch (e) {
    console.error("No se pudo leer el catálogo guardado", e);
    return enMemoria?.datos ?? armarDesdeLaBase();
  }

  // No hay copia, se invalidó o está vieja: se rearma desde la base.
  const inicio = new Date(ahora);
  let datos: Guardado;
  try {
    datos = await armarDesdeLaBase();
  } catch (e) {
    // La base no responde (ej. sin cuota en Neon): se sigue con la última copia buena.
    console.error("No se pudo rearmar el catálogo desde la base", e);
    if (anterior) return anterior;
    const respaldo = await r2.get(RESPALDO).catch(() => null);
    if (respaldo) {
      const guardado = (await respaldo.json()) as Guardado;
      enMemoria = { etag: "respaldo", datos: guardado, revisadoEn: ahora };
      return guardado;
    }
    throw e;
  }

  const texto = JSON.stringify(datos);
  // Si alguien invalidó la copia mientras se leía la base, no se guarda (quedaría con datos viejos).
  const guardado = await r2
    .put(CLAVE, texto, obj ? { onlyIf: { uploadedBefore: inicio } } : undefined)
    .catch((e: unknown) => (console.error("No se pudo guardar el catálogo", e), null));
  enMemoria = guardado ? { etag: guardado.etag, datos, revisadoEn: ahora } : null;
  if (guardado) await r2.put(RESPALDO, texto).catch(() => null);
  return datos;
});

/** Marca la copia como vieja (después de un cambio en el admin); la próxima visita la rearma. */
export async function invalidarCatalogo() {
  enMemoria = null;
  const env = await getEnv();
  await env.R2_IMAGES.put(CLAVE, JSON.stringify({ invalido: true }));
}

/** Claves de R2 que no son fotos (la ruta /img no debe servirlas). */
export const esClaveInterna = (key: string) => key.startsWith("cache/");
