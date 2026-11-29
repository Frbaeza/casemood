import { cache } from "react";
import { CARCASAS_DISPONIBLES } from "@/lib/carcasas-disponibles";
import type { Orden } from "@/lib/catalog-orden";
import { type CatalogoGuardado, getCatalogoGuardado } from "@/lib/catalogo-guardado";
import type { RegionCotizable } from "@/lib/envios";

// Todo se lee de la copia guardada del catálogo (solo productos activos), no de la base de datos:
// ver catalogo-guardado.ts. Las funciones conservan los mismos datos y el mismo orden que antes.

type Producto = CatalogoGuardado["productos"][number];

/** Datos mínimos para mostrar una tarjeta de producto. */
export type ProductoTarjeta = {
  id: number;
  nombre: string;
  slug: string;
  precio: number;
  creadoEn: Date;
  imagenes: { key: string }[];
  // Para "Agregar" desde la tarjeta: universal (0), un solo iPhone (se agrega directo) o varios (hay que elegir).
  _count: { variantes: number };
  variantes: { variante: { nombre: string } }[];
};

/** Índices para buscar rápido dentro de la copia (se arman una vez por request). */
const getIndices = cache(async () => {
  const c = await getCatalogoGuardado();
  const variantes = new Map(c.modelos.flatMap((m) => m.variantes.map((v) => [v.id, v] as const)));
  const categorias = new Map(c.categorias.map((cat) => [cat.id, cat]));
  return { c, variantes, categorias };
});
type Indices = Awaited<ReturnType<typeof getIndices>>;

function tarjeta(p: Producto, variantes: Indices["variantes"]): ProductoTarjeta {
  return {
    id: p.id,
    nombre: p.nombre,
    slug: p.slug,
    precio: p.precio,
    creadoEn: new Date(p.creadoEn),
    imagenes: p.imagenes.slice(0, 1).map((key) => ({ key })),
    _count: { variantes: p.variantes.length },
    variantes: p.variantes
      .filter((pv) => pv.disponible && variantes.get(pv.varianteId)?.activo)
      .slice(0, 2)
      .map((pv) => ({ variante: { nombre: variantes.get(pv.varianteId)!.nombre } })),
  };
}

/** Mismo orden que antes en la base: destacados y más nuevos, por precio o por fecha. */
function ordenar(lista: Producto[], orden: Orden): Producto[] {
  const porFecha = (a: Producto, b: Producto) => b.creadoEn - a.creadoEn;
  const comparar: (a: Producto, b: Producto) => number =
    orden === "precio-asc"
      ? (a, b) => a.precio - b.precio || porFecha(a, b)
      : orden === "precio-desc"
        ? (a, b) => b.precio - a.precio || porFecha(a, b)
        : orden === "nuevos"
          ? porFecha
          : (a, b) => Number(b.destacado) - Number(a.destacado) || porFecha(a, b);
  return [...lista].sort(comparar);
}

/** Productos de una categoría por slug, o todos si no se indica. */
function deCategoria(productos: Producto[], categorias: Indices["categorias"], slug?: string) {
  return slug ? productos.filter((p) => categorias.get(p.categoriaId)?.slug === slug) : productos;
}

/** true si algún producto de la lista está disponible para esa versión. */
const hayPara = (productos: Producto[], varianteId: number) =>
  productos.some((p) => p.variantes.some((pv) => pv.varianteId === varianteId && pv.disponible));

/**
 * Todos los modelos visibles con sus versiones visibles. Cada versión indica si tiene productos
 * disponibles (de la categoría, si se indica); las que no, se muestran como "Sin stock".
 */
export const getModelos = cache(async (categoriaSlug?: string) => {
  const { c, categorias } = await getIndices();
  const productos = deCategoria(c.productos, categorias, categoriaSlug);
  return c.modelos
    .filter((m) => m.activo && m.variantes.some((v) => v.activo))
    .map((m) => {
      const visibles = m.variantes.filter((v) => v.activo);
      return {
        id: m.id,
        nombre: m.nombre,
        slug: m.slug,
        versiones: visibles.length,
        conProductos: visibles.filter((v) => hayPara(productos, v.id)).length,
      };
    });
});

/** Modelo con todas sus versiones visibles, marcando cuáles tienen productos disponibles. */
export const getModelo = cache(async (slug: string, categoriaSlug?: string) => {
  const { c, categorias } = await getIndices();
  const modelo = c.modelos.find((m) => m.slug === slug && m.activo);
  if (!modelo) return null;
  const productos = deCategoria(c.productos, categorias, categoriaSlug);
  return {
    id: modelo.id,
    nombre: modelo.nombre,
    slug: modelo.slug,
    // Sin categoría siempre hay algo (productos universales), así que ninguna versión queda "Sin stock".
    variantes: modelo.variantes
      .filter((v) => v.activo)
      .map((v) => ({ id: v.id, nombre: v.nombre, slug: v.slug, disponible: !categoriaSlug || hayPara(productos, v.id) })),
  };
});

export const getVariante = cache(async (modeloSlug: string, varianteSlug: string) => {
  const { c } = await getIndices();
  const modelo = c.modelos.find((m) => m.slug === modeloSlug && m.activo);
  const v = modelo?.variantes.find((x) => x.slug === varianteSlug && x.activo);
  return modelo && v ? { id: v.id, nombre: v.nombre, slug: v.slug, modelo: { nombre: modelo.nombre, slug: modelo.slug } } : null;
});

/** Productos activos compatibles y disponibles para la variante, más los universales (sin variantes). */
export async function getProductosParaVariante(varianteId: number, categoriaSlug?: string, ordenElegido: Orden = "recomendados") {
  const { c, variantes, categorias } = await getIndices();
  const paraVariante = (p: Producto) => p.variantes.some((pv) => pv.varianteId === varianteId && pv.disponible);
  const universal = (p: Producto) => p.variantes.length === 0;

  // Primero lo hecho para esta variante y después lo universal (cargadores, tazas…).
  const buscar = (slug?: string) => {
    const lista = deCategoria(c.productos, categorias, slug);
    const todos = [...ordenar(lista.filter(paraVariante), ordenElegido), ...ordenar(lista.filter(universal), ordenElegido)];
    // Precio o fecha: una sola lista ordenada.
    return (ordenElegido === "recomendados" ? todos : ordenar(todos, ordenElegido)).map((p) => tarjeta(p, variantes));
  };

  // Solo las categorías que tienen algo para esta variante (para los chips).
  const conAlgo = new Set(c.productos.filter((p) => paraVariante(p) || universal(p)).map((p) => p.categoriaId));
  const lista = c.categorias.filter((cat) => conAlgo.has(cat.id)).map(({ id, nombre, slug }) => ({ id, nombre, slug }));

  // Filtro que no aplica a esta variante (link viejo o de otro modelo): se muestra todo.
  const categoriaActiva = lista.find((cat) => cat.slug === categoriaSlug);
  const productos = categoriaSlug && !categoriaActiva ? buscar() : buscar(categoriaSlug);
  return { productos, categorias: lista, categoriaActiva };
}

export async function getDestacados(limite = 6) {
  const { c, variantes } = await getIndices();
  return ordenar(c.productos.filter((p) => p.destacado), "nuevos")
    .slice(0, limite)
    .map((p) => tarjeta(p, variantes));
}

/**
 * Categorías con productos activos: cantidad, una foto de portada (el destacado o el más nuevo)
 * y si sus productos dependen del modelo de iPhone (`porModelo`, ej. Carcasas).
 */
export const getCategoriasConProductos = cache(async () => {
  const { c } = await getIndices();
  return c.categorias.flatMap((cat) => {
    const productos = c.productos.filter((p) => p.categoriaId === cat.id);
    if (productos.length === 0) return [];
    const portada = ordenar(productos.filter((p) => p.imagenes.length > 0), "recomendados")[0];
    return [
      {
        id: cat.id,
        nombre: cat.nombre,
        slug: cat.slug,
        cantidad: productos.length,
        // Foto elegida en el admin; si no hay, la del producto destacado o más nuevo.
        imagen: cat.imagenKey ?? portada?.imagenes[0],
        porModelo: productos.some((p) => p.variantes.length > 0),
      },
    ];
  });
});

/** Versiones de iPhone que tienen plantilla para "Diseña tu carcasa", agrupadas por modelo. */
export const getVariantesPersonalizables = cache(async () => {
  const { c } = await getIndices();
  const conPlantilla = new Set<string>(CARCASAS_DISPONIBLES);
  return c.modelos
    .filter((m) => m.activo)
    .map((m) => ({
      nombre: m.nombre,
      slug: m.slug,
      variantes: m.variantes.filter((v) => v.activo && conPlantilla.has(v.slug)).map(({ id, nombre, slug }) => ({ id, nombre, slug })),
    }))
    .filter((m) => m.variantes.length > 0);
});

export const POR_PAGINA = 48;

/** Productos activos de una categoría (de cualquier modelo), o de todas si no se indica, paginados. */
export async function getProductosDeCategoria(slug: string | undefined, pagina = 1, orden: Orden = "recomendados") {
  const { c, variantes, categorias } = await getIndices();
  const lista = ordenar(deCategoria(c.productos, categorias, slug), orden);
  const productos = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((p) => tarjeta(p, variantes));
  return { productos, total: lista.length, paginas: Math.max(1, Math.ceil(lista.length / POR_PAGINA)) };
}

/** Búsqueda por nombre (todas las palabras). Incluye la categoría para filtrar con chips. */
export async function buscarProductos(texto: string, orden: Orden = "recomendados") {
  const { c, variantes, categorias } = await getIndices();
  const palabras = texto.trim().toLocaleLowerCase("es-CL").split(/\s+/).filter(Boolean).slice(0, 5);
  if (palabras.length === 0) return [];
  const encontrados = c.productos.filter((p) => {
    const nombre = p.nombre.toLocaleLowerCase("es-CL");
    return palabras.every((w) => nombre.includes(w));
  });
  return ordenar(encontrados, orden)
    .slice(0, 60)
    .map((p) => ({ ...tarjeta(p, variantes), categoria: { slug: categorias.get(p.categoriaId)?.slug ?? "" } }));
}

export const getProducto = cache(async (slug: string) => {
  const { c, categorias } = await getIndices();
  const p = c.productos.find((x) => x.slug === slug);
  if (!p) return null;
  const categoria = categorias.get(p.categoriaId);
  return {
    id: p.id,
    nombre: p.nombre,
    slug: p.slug,
    descripcion: p.descripcion,
    precio: p.precio,
    categoria: { nombre: categoria?.nombre ?? "", slug: categoria?.slug ?? "" },
    imagenes: p.imagenes.map((key) => ({ key })),
    // Versiones visibles (de modelos visibles), en el orden de los modelos y sus versiones.
    variantes: c.modelos.flatMap((m) =>
      m.activo
        ? m.variantes.flatMap((v) => {
            const pv = v.activo ? p.variantes.find((x) => x.varianteId === v.id) : undefined;
            return pv ? [{ disponible: pv.disponible, variante: { id: v.id, nombre: v.nombre, modelo: { id: m.id, nombre: m.nombre } } }] : [];
          })
        : [],
    ),
  };
});

/** Productos activos por id (para revisar el pedido con precios, nombres y fotos vigentes). */
export async function getProductosPorId(ids: number[]) {
  const { c } = await getIndices();
  const buscados = new Set(ids);
  return c.productos.filter((p) => buscados.has(p.id));
}

/** Lo que lista el sitemap: productos activos, categorías con productos y modelos visibles. */
export async function getParaSitemap() {
  const { c } = await getIndices();
  const conProductos = new Set(c.productos.map((p) => p.categoriaId));
  return {
    productos: c.productos.map((p) => ({ slug: p.slug, actualizadoEn: new Date(p.actualizadoEn), imagenes: p.imagenes.slice(0, 3) })),
    categorias: c.categorias.filter((cat) => conProductos.has(cat.id)).map((cat) => ({ slug: cat.slug })),
    modelos: c.modelos
      .filter((m) => m.activo)
      .map((m) => ({ slug: m.slug, variantes: m.variantes.filter((v) => v.activo).map((v) => ({ slug: v.slug })) })),
  };
}

/** Regiones con su tarifa de envío (para el cotizador del footer). Solo las que tienen zona asignada. */
export const getRegionesEnvio = cache(async (): Promise<RegionCotizable[]> => {
  const { c } = await getIndices();
  return c.regiones.flatMap((r) =>
    r.zona
      ? [
          {
            id: r.id,
            nombre: r.nombre,
            zona: r.zona.nombre,
            punto: { XS: r.zona.puntoXS, S: r.zona.puntoS },
            domicilio: { XS: r.zona.domicilioXS, S: r.zona.domicilioS },
          },
        ]
      : [],
  );
});
