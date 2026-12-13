'use strict';

// Extra rules on top of EasyList and EasyPrivacy.
//
// Raptive (AdThrive) and Ad-Shield serve ads from numbered domains such as
// 7.html-load.com. When a request is blocked they retry with another path or
// another related domain. EasyList blocks some of those paths, so the shield
// counts them, but the ad frame still loads. Block the whole chain instead.
//
// The cosmetic rules hide ad slots that stay in the page after the scripts are
// blocked. They are generic on purpose, so they also help on other sites.
module.exports = `
! Aegis extra ad rules
||html-load.com^
||html-load.cc^
||content-load.com^
||content-loader.com^
||js-load.com^
||js-loader.com^
||css-load.com^
||css-loader.com^
||error-report.com^
||evenyippee.com^
||ads.adthrive.com^
||scripts.mediavine.com^

! Ad slots and ad frames
##.adthrive
##.adthrive-ad
##[class^="adthrive"]
##[id^="adthrive"]
##.mv-ad-box
##.mv-ad
##.mv-sticky-ad
##.mv-outstream
##[id^="mv-creation-"]
##.adsbygoogle
##ins.adsbygoogle
##[id^="div-gpt-ad"]
##[id^="google_ads_"]
##iframe[src*="doubleclick.net"]
##[data-ad-slot]
##[data-ad-client]
##[aria-label="Advertisement"]
##[aria-label="advertisement"]
##[class*="adchoices"]
##img[src*="adchoices"]
##[class*="ad-slot"]
##[id*="ad-slot"]
##[class*="ad-container"]
##[id*="ad-container"]
##[class*="ad-unit"]
##[id*="ad-unit"]
##[class^="ad-banner"]
##[class*="-ad-banner"]
##[class*="ad-placeholder"]
##[class*="sticky-ad"]
##[class*="adhesion"]
##[class*="outstream"]
##[id*="outstream"]
##[class*="advert"]
##[id*="advert"]
##[id^="taboola-"]
##.taboola
##[id*="outbrain"]
`;
