/**
 * Decides before first paint whether the onboarding shows (see onboarding.tsx). Lives apart from the
 * client component so the server layout can inline it.
 */
export const ONBOARDING_ATTR = "data-hw-onboarding";

/** Runs in <head> before first paint. Kept dependency-free and tiny. */
export const ONBOARDING_SCRIPT = `try{var d=document.documentElement,s=localStorage,q=new URLSearchParams(location.search);if(location.pathname.indexOf('/listings')===0){var seen=!!s.getItem('hw:v1:onboarded');for(var i=0;!seen&&i<s.length;i++){var k=s.key(i);if(k&&k.indexOf('hw:v1:')===0)seen=true}if(q.has('onboarding')||!seen)d.setAttribute('${ONBOARDING_ATTR}','')}}catch(e){}`;
