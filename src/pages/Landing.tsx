import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Binary,
  Crop,
  Focus,
  History,
  Layers,
  Minimize2,
  Palette,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Waves,
  Download,
  Wand2,
} from 'lucide-react';
import heroImage from '../assets/images/sample_lowlight_street_1797955018117.jpg';
import portraitImage from '../assets/images/sample_portrait_studio_1797955014469.jpg';
import macroImage from '../assets/images/sample_botanical_macro_1797955015616.jpg';
import architectureImage from '../assets/images/sample_architecture_detail_1797955015658.jpg';

const MODULES = [
  { icon: SlidersHorizontal, name: 'Enhancement Studio', text: 'Presets plus brightness, contrast, exposure, gamma, saturation and sharpness — with before/after comparison.' },
  { icon: BarChart3, name: 'Histogram Processing', text: 'CLAHE, adaptive and global equalization, and contrast stretching with live histogram statistics.' },
  { icon: Waves, name: 'Noise Reduction', text: 'Non-Local Means, Bilateral, Median and Gaussian denoising at full resolution.' },
  { icon: Focus, name: 'Image Sharpening', text: 'Unsharp Mask, Laplacian, High-Pass and Edge Enhancement for crisper detail.' },
  { icon: ScanLine, name: 'Edge Detection', text: 'Canny and Sobel edge maps with a step-by-step pipeline view.' },
  { icon: Binary, name: 'Image Segmentation', text: 'Otsu thresholding and region separation for analysis and masking.' },
  { icon: Palette, name: 'Color Processing', text: 'Grayscale conversion and per-channel inspection of your image.' },
  { icon: Crop, name: 'Transformations', text: 'Rotate, flip and resize with correct output dimensions.' },
  { icon: Activity, name: 'Image Analysis', text: 'Quality metrics including PSNR and SSIM on every processed result.' },
  { icon: Layers, name: 'Batch Processing', text: 'Apply the same operation to multiple images in one run.' },
  { icon: Minimize2, name: 'Image Compression', text: 'JPEG and WebP compression, up to 50 MB per image.' },
  { icon: History, name: 'Processing History', text: 'Every run logged with its parameters, metrics and dimensions.' },
];

const SAMPLES = [
  { src: heroImage, alt: 'Low-light street scene sample image in DIES Studio', label: 'Low-light street' },
  { src: portraitImage, alt: 'Studio portrait sample image in DIES Studio', label: 'Studio portrait' },
  { src: macroImage, alt: 'Botanical macro photograph sample image in DIES Studio', label: 'Botanical macro' },
  { src: architectureImage, alt: 'Architecture detail sample image in DIES Studio', label: 'Architecture detail' },
];

const FAQS = [
  {
    q: 'Is DIES Studio free?',
    a: 'Yes. Every module is free, with 20 operations per day on the Free plan. Pro (unlimited operations, larger batches) is $4.99/month — see the Pricing page.',
  },
  {
    q: 'Which image formats are supported?',
    a: 'You can upload JPEG, PNG and WebP images, and export your results as JPEG, PNG or WebP.',
  },
  {
    q: 'What are the file size limits?',
    a: 'Editing modules accept images up to 12 MB. The Compression module accepts larger files — up to 50 MB per image, 10 files and 100 MB in total.',
  },
  {
    q: 'How is my image processed?',
    a: 'Processing runs on our server using real digital image processing algorithms, and your processing history is stored in Firestore under your account. Your images are not sold or shared.',
  },
  {
    q: 'Do I need to install anything?',
    a: 'No. DIES Studio runs entirely in your browser — create a free account, upload an image or pick a sample, and start processing.',
  },
];

export function Landing() {
  return (
    <div className="min-h-screen bg-[#ECEEF2] text-[#14171F] dark:bg-[#0E1015] dark:text-[#F1F3F7]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link to="/" className="flex items-center gap-2 font-bold tracking-tight" aria-label="DIES Studio home">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4F5CEB] text-white">
            <Wand2 className="h-5 w-5" aria-hidden />
          </span>
          DIES Studio
        </Link>
        <nav className="flex items-center gap-2 text-sm font-medium" aria-label="Primary">
          <a href="#modules" className="hidden rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10 sm:block">Modules</a>
          <a href="#how" className="hidden rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10 sm:block">How it works</a>
          <a href="#faq" className="hidden rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10 sm:block">FAQ</a>
          <Link to="/pricing" className="hidden rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10 sm:block">Pricing</Link>
          <Link to="/login" className="rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10">Sign in</Link>
          <Link to="/register" className="rounded-lg bg-[#4F5CEB] px-4 py-2 text-white hover:bg-[#404CD6]">Try free</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-8 lg:grid-cols-2">
          <div>
            <p className="mb-4 inline-block rounded-full bg-[#4F5CEB]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[#4F5CEB]">
              Free now · Pro $4.99/month
            </p>
            <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Real image enhancement, with real algorithms.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-[#5C6370] dark:text-[#9CA3AF]">
              DIES Studio is a free Digital Image Enhancement System in your browser — CLAHE, Non-Local Means
              denoising, Canny edge detection, compression and more, each result measured with PSNR and SSIM.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="inline-flex items-center gap-2 rounded-xl bg-[#4F5CEB] px-6 py-3 font-semibold text-white hover:bg-[#404CD6]">
                Start enhancing free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <a href="#modules" className="inline-flex items-center rounded-xl bg-white px-6 py-3 font-semibold shadow-sm hover:bg-[#F5F6F8] dark:bg-[#171A21] dark:hover:bg-[#1E222B]">
                Explore modules
              </a>
            </div>
            <p className="mt-4 text-sm text-[#5C6370] dark:text-[#9CA3AF]">No install. Sample images included — try before you upload.</p>
          </div>
          <figure className="overflow-hidden rounded-3xl shadow-xl">
            <img src={heroImage} alt="Low-light street scene enhanced with DIES Studio" className="h-full w-full object-cover" loading="eager" />
          </figure>
        </section>

        <section aria-label="Sample images" className="mx-auto max-w-6xl px-5 pb-16">
          <h2 className="text-2xl font-bold tracking-tight">Try it on a sample</h2>
          <p className="mt-2 text-[#5C6370] dark:text-[#9CA3AF]">Built-in samples open straight in the Enhancement Studio after sign-up.</p>
          <ul className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {SAMPLES.map((s) => (
              <li key={s.label} className="overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-[#171A21]">
                <img src={s.src} alt={s.alt} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                <p className="px-4 py-3 text-sm font-medium">{s.label}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="modules" className="mx-auto max-w-6xl scroll-mt-8 px-5 pb-16">
          <h2 className="text-2xl font-bold tracking-tight">Twelve processing modules</h2>
          <p className="mt-2 max-w-2xl text-[#5C6370] dark:text-[#9CA3AF]">
            Every module runs a real, named algorithm — not a black-box filter — and reports exactly what it did.
          </p>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <li key={m.name} className="rounded-2xl bg-white p-5 shadow-sm dark:bg-[#171A21]">
                <m.icon className="h-6 w-6 text-[#4F5CEB]" aria-hidden />
                <h3 className="mt-3 font-semibold">{m.name}</h3>
                <p className="mt-1 text-sm text-[#5C6370] dark:text-[#9CA3AF]">{m.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-8 px-5 pb-16">
          <h2 className="text-2xl font-bold tracking-tight">How it works</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              { icon: Upload, title: '1. Upload or pick a sample', text: 'JPEG, PNG or WebP up to 12 MB for editing — or start instantly with a built-in sample.' },
              { icon: Wand2, title: '2. Process with real algorithms', text: 'Choose a module, tune the parameters, and compare before/after with PSNR and SSIM metrics.' },
              { icon: Download, title: '3. Download your result', text: 'Export as JPEG, PNG or WebP at full resolution. Every run is saved to your history.' },
            ].map((step) => (
              <li key={step.title} className="rounded-2xl bg-white p-5 shadow-sm dark:bg-[#171A21]">
                <step.icon className="h-6 w-6 text-[#4F5CEB]" aria-hidden />
                <h3 className="mt-3 font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm text-[#5C6370] dark:text-[#9CA3AF]">{step.text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex gap-3 rounded-2xl bg-[#4F5CEB]/10 p-5">
            <ShieldCheck className="h-6 w-6 shrink-0 text-[#4F5CEB]" aria-hidden />
            <p className="text-sm">
              <strong>Honest privacy note:</strong> image processing runs on our server, and your processing
              history is stored in Firestore under your account so you can revisit past runs. We do not sell
              or share your images.
            </p>
          </div>
        </section>

        <section id="faq" className="mx-auto max-w-3xl scroll-mt-8 px-5 pb-20">
          <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
          <div className="mt-6 space-y-3">
            {FAQS.map((f) => (
              <details key={f.q} className="rounded-2xl bg-white p-5 shadow-sm dark:bg-[#171A21]">
                <summary className="cursor-pointer font-semibold">{f.q}</summary>
                <p className="mt-2 text-sm text-[#5C6370] dark:text-[#9CA3AF]">{f.a}</p>
              </details>
            ))}
          </div>
          <div className="mt-10 rounded-3xl bg-[#4F5CEB] p-8 text-center text-white">
            <h2 className="text-2xl font-bold">Enhance your first image free</h2>
            <p className="mt-2 text-white/85">Free now, every module included. Pro removes the daily limit for $4.99/month.</p>
            <Link to="/register" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 font-semibold text-[#4F5CEB] hover:bg-[#F5F6F8]">
              Create free account <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/5 py-8 dark:border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-sm text-[#5C6370] dark:text-[#9CA3AF]">
          <p>DIES Studio — Digital Image Enhancement System</p>
          <nav className="flex gap-4" aria-label="Footer">
            <Link to="/login" className="hover:text-[#4F5CEB]">Sign in</Link>
            <Link to="/register" className="hover:text-[#4F5CEB]">Create account</Link>
            <a href="#faq" className="hover:text-[#4F5CEB]">FAQ</a>
            <Link to="/pricing" className="hover:text-[#4F5CEB]">Pricing</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
