export const colorThemes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'] as const;
export type AppearancePreference={theme:string;calendar:string;glassEnabled?:boolean;glassIntensity?:number;glassBlur?:number;reflectionIntensity?:number;motionEffects?:boolean;motionIntensity?:number};

export const DEFAULT_APPEARANCE={theme:'green',glassEnabled:false,glassIntensity:55,glassBlur:50,reflectionIntensity:50,motionEffects:true,motionIntensity:55} as const;
export function clampAppearance(value:unknown,fallback:number){return Number.isInteger(value)&&Number(value)>=0&&Number(value)<=100?Number(value):fallback}
export function normalizeAppearance(preference:Partial<AppearancePreference>){
 const legacy=preference.theme==='liquid-glass';
 return {
  theme:legacy?'navy':colorThemes.includes(preference.theme as typeof colorThemes[number])?preference.theme!:DEFAULT_APPEARANCE.theme,
  glassEnabled:legacy||preference.glassEnabled===true,
  glassIntensity:clampAppearance(preference.glassIntensity,DEFAULT_APPEARANCE.glassIntensity),
  glassBlur:clampAppearance(preference.glassBlur,DEFAULT_APPEARANCE.glassBlur),
  reflectionIntensity:clampAppearance(preference.reflectionIntensity,DEFAULT_APPEARANCE.reflectionIntensity),
  motionEffects:preference.motionEffects!==false,
  motionIntensity:clampAppearance(preference.motionIntensity,DEFAULT_APPEARANCE.motionIntensity),
 };
}
