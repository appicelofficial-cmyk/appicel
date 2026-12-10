import {redirect} from "next/navigation";
export const metadata={title:"監視の初期設定 | Appicel",robots:{index:false,follow:false}};
export default function Page(){redirect("/admin/setup");}
