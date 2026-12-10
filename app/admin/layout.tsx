import type {Metadata,Viewport} from "next";
export const metadata:Metadata={title:"Appicel管理",robots:{index:false,follow:false},manifest:"/admin/manifest.webmanifest",applicationName:"Appicel管理",appleWebApp:{capable:true,title:"Appicel管理",statusBarStyle:"black-translucent"},icons:{icon:"/admin/icon-192.png",apple:"/admin/apple-touch-icon.png"}};
export const viewport:Viewport={themeColor:"#09090b"};
export default function AdminLayout({children}:{children:React.ReactNode}){return children;}
