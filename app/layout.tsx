import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata={title:'روز | زمانِ ما',description:'تقویم دونفره، برنامه‌های مشترک و زمان‌های آزاد شما',manifest:'/manifest.webmanifest',icons:{icon:'/icons/icon-192.png',apple:'/icons/apple-touch-icon.png'},appleWebApp:{capable:true,statusBarStyle:'black-translucent',title:'روز'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="fa" dir="rtl"><head><meta name="theme-color" content="#111513"/><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/></head><body>{children}</body></html>}
