import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { ImageCarousel } from "@/components/image-carousel";
import { ProductInquiry, type GrupoCompatibilidad } from "@/components/product-inquiry";
import { getProducto, getRegionesEnvio } from "@/lib/catalog";
import { getTienda } from "@/lib/configuracion";
import { descripcionAutomatica, envioParaGoogle } from "@/lib/datos-google";
import { formatCLP, imgUrl } from "@/lib/format";
import { absoluta } from "@/lib/sitio";

function resumen(texto: string, max = 160) {
  const limpio = texto.replace(/\s+/g, " ").trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

type Producto = NonNullable<Awaited<ReturnType<typeof getProducto>>>;

/** La descripción escrita en el admin o, si no hay, una automática con los modelos de iPhone (para Google). */
function descripcionGoogle(p: Producto, tienda: { nombre: string; comunaOrigen: string }, max = 160) {
  return (
    resumen(p.descripcion, max) ||
    descripcionAutomatica({
      nombre: p.nombre,
      modelos: p.variantes.filter((v) => v.disponible).map((v) => v.variante.nombre),
      tienda: tienda.nombre,
      comunaOrigen: tienda.comunaOrigen,
    })
  );
}

export async function generateMetadata({ params }: PageProps<"/producto/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const producto = await getProducto(slug);
  if (!producto) return {};

  const tienda = await getTienda();
  const storeName = tienda.nombre;
  const descripcion = descripcionGoogle(producto, tienda);
  const imagen = producto.imagenes[0];

  return {
    title: producto.nombre,
    description: descripcion,
    alternates: { canonical: `/producto/${producto.slug}` },
    openGraph: {
      type: "website",
      title: `${producto.nombre} · ${formatCLP(producto.precio)}`,
      description: descripcion,
      siteName: storeName,
      locale: "es_CL",
      url: `/producto/${producto.slug}`,
      images: imagen ? [{ url: imgUrl(imagen.key), width: 1200, height: 1200, alt: producto.nombre }] : undefined,
    },
    twitter: { card: imagen ? "summary_large_image" : "summary" },
  };
}

export default async function ProductoPage({ params, searchParams }: PageProps<"/producto/[slug]">) {
  const { slug } = await params;
  const { v } = await searchParams;
  const producto = await getProducto(slug);
  if (!producto) notFound();

  const [tienda, regionesEnvio] = await Promise.all([getTienda(), getRegionesEnvio()]);
  const varianteDesdeUrl = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : undefined;

  // Agrupar variantes por modelo (ya vienen ordenadas por modelo y variante).
  const grupos: GrupoCompatibilidad[] = [];
  for (const pv of producto.variantes) {
    const modelo = pv.variante.modelo.nombre;
    let grupo = grupos.at(-1);
    if (grupo?.modelo !== modelo) {
      grupo = { modelo, variantes: [] };
      grupos.push(grupo);
    }
    grupo.variantes.push({ id: pv.variante.id, nombre: pv.variante.nombre, disponible: pv.disponible });
  }

  // Ficha para Google: nombre, descripción, fotos, precio y envío del producto.
  const datosGoogle = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: producto.nombre,
    description: descripcionGoogle(producto, tienda, 500),
    image: producto.imagenes.map((i) => absoluta(imgUrl(i.key))),
    category: producto.categoria.nombre,
    url: absoluta(`/producto/${producto.slug}`),
    offers: {
      "@type": "Offer",
      price: producto.precio,
      priceCurrency: "CLP",
      availability: "https://schema.org/InStock",
      itemCondition: "https://schema.org/NewCondition",
      url: absoluta(`/producto/${producto.slug}`),
      seller: { "@type": "Organization", name: tienda.nombre },
      shippingDetails: envioParaGoogle(regionesEnvio),
    },
  };

  return (
    <div className="pt-3 pb-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(datosGoogle).replace(/</g, "\\u003c") }}
      />
      <BackLink href={`/categoria/${producto.categoria.slug}`} historial>
        Volver
      </BackLink>

      <div className="mt-2">
        <ImageCarousel keys={producto.imagenes.map((i) => i.key)} alt={producto.nombre} />
      </div>

      <p className="mt-5 text-center text-base text-ink-soft">{producto.categoria.nombre}</p>
      <h1 className="mt-1 text-center font-display text-3xl leading-tight font-bold">{producto.nombre}</h1>
      <p className="mt-2 text-center font-display text-3xl font-bold text-brand">{formatCLP(producto.precio)}</p>

      {producto.descripcion && (
        <div className="mt-6 text-lg leading-relaxed whitespace-pre-line">{producto.descripcion}</div>
      )}

      <ProductInquiry
        producto={producto.nombre}
        item={{ productoId: producto.id, slug: producto.slug, precio: producto.precio, imagen: producto.imagenes[0]?.key ?? null }}
        grupos={grupos}
        whatsapp={tienda.whatsapp}
        varianteDesdeUrl={varianteDesdeUrl}
      />
    </div>
  );
}
