"use strict";
loadHomeReferralExample();loadLeaderboard();
auth.onAuthStateChanged(async user=>{currentUser=user||null;userData=null;stopLiveListeners();if(currentUser){try{await loadCurrentProfile(currentUser);updateNavigation();showDashTab('dashOverview');if(location.pathname.startsWith("/blog"))renderBlogRoute();else if(renderSitePageRoute()){}else{const onAdmin=document.getElementById("admin").classList.contains("active");if(!(onAdmin&&userData&&userData.is_admin===true))showPage("dashboard")}}catch(e){console.error(e);updateNavigation();if(location.pathname.startsWith("/blog"))renderBlogRoute();else if(renderSitePageRoute()){}else showPage("dashboard")}}else{updateNavigation();loadHomeReferralExample();loadLeaderboard();if(location.pathname.startsWith("/blog"))renderBlogRoute();else if(renderSitePageRoute()){}else if(!document.getElementById("home").classList.contains("active"))openAuth("login")}});
window.addEventListener("popstate",()=>{if(location.pathname.startsWith("/blog"))renderBlogRoute();else if(renderSitePageRoute()){}else if(currentUser)showPage("dashboard");else showPage("home")});
if(location.pathname.startsWith("/blog"))renderBlogRoute();else if(location.pathname==="/pages"||location.pathname.startsWith("/page/"))renderSitePageRoute();
initCollapsibles();
try{console.log("NaijaRemoteHub build v3 2026-11-19")}catch(e){}
