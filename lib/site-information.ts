export const INFORMATION_LINKS=[
 {href:"/guide",title:"Appicelとは",section:"guide"},
 {href:"/pricing",title:"料金表",section:"pricing"},
 {href:"/terms",title:"利用規約",section:"terms"},
 {href:"/privacy",title:"プライバシーポリシー",section:"privacy"},
 {href:"/legal",title:"特定商取引法に基づく表記",section:"legal"},
 {href:"/contact",title:"お問い合わせ",section:"contact"},
] as const;
export type InformationSection=typeof INFORMATION_LINKS[number]["section"];
