// UI behavior checks; run via Playwright MCP browser_run_code_unsafe filename.
async (page) => {
  await page.reload();
  await page.getByRole("status").filter({hasText:"index is ready"}).waitFor({timeout:15000});
  await page.getByRole("searchbox").fill("BST");
  await page.getByRole("button",{name:"Search",exact:true}).click();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  if(await page.getByRole("button",{name:"Clear search",exact:true}).count()!==1) throw new Error("Search needs a clear control");
  await page.getByRole("button",{name:"Clear search",exact:true}).click();
  if(await page.getByRole("searchbox").inputValue()!=="") throw new Error("Clear kept the query");
  if(await page.locator(".result-row").count()) throw new Error("Clear kept stale results");
  if(!await page.getByRole("searchbox").evaluate(input=>input===document.activeElement)) throw new Error("Clear lost input focus");
  const scratch=await page.context().newPage();
  try {
    await scratch.addInitScript(()=> {
      window.__uxRequests=[];window.__uxReplies=0;window.__uxDelay=200;window.__uxFail=false;
      window.Worker=class {
        closed=false;
        postMessage(message) {
          if(message.type==="init") {setTimeout(()=>{if(!this.closed)this.onmessage?.({data:{type:"ready",documents:10,lectures:2,denseAvailable:true,courses:[{id:"1",title:"Algorithms"},{id:"2",title:"Compilers"}]}})},0);return;}
          window.__uxRequests.push(message);
          setTimeout(()=> {
            if(this.closed)return;
            window.__uxReplies++;
            const data=window.__uxFail ? {type:"error",id:message.id,message:"Fixture download failure"} : {type:"results",id:message.id,query:message.query,mode:message.mode,elapsedMs:3,interpretations:[],corrections:[],terms:[],weak:false,support:1,suggestions:[],results:[{lecture:"fixture/1",course:"Fixture course",title:message.query,youtube:"CSkN0wj0zZU",score:1,best:{id:"fixture",start:30,end:60,snippet:"A passage used only for UI interaction tests."},more:[]}]};
            this.onmessage?.({data});
          },window.__uxDelay);
        }
        terminate(){this.closed=true;}
      };
    });
    const base=page.url().split("?")[0];
    // A shared link runs its search; switching mode while that first search is pending must win.
    await scratch.goto(`${base}?q=First+hybrid+request&mode=hybrid`);
    if(await scratch.getByRole("searchbox").inputValue()!=="First hybrid request")throw new Error("Shared link did not restore the query");
    await scratch.getByRole("radio",{name:"Keyword",exact:true}).check();
    if(await scratch.evaluate(()=>window.__uxRequests.at(-1).mode)!=="keyword")throw new Error("First-search mode switch leaves unwanted hybrid job active");
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    if(new URL(scratch.url()).search!=="?q=First+hybrid+request")throw new Error("Mode change did not update the address bar");
    await scratch.getByRole("button",{name:"Clear search",exact:true}).click();
    if(new URL(scratch.url()).search!=="")throw new Error("Clear left the search in the address bar");
    await scratch.goBack();
    await scratch.locator(".result-row").first().waitFor();
    if(await scratch.getByRole("searchbox").inputValue()!=="First hybrid request")throw new Error("Back did not restore the previous search");
    await scratch.goForward();
    await scratch.locator(".result-row").waitFor({state:"detached"});
    await scratch.getByRole("searchbox").fill("typed but not sent");
    await scratch.getByRole("navigation",{name:"Jump to courses by letter"}).getByRole("link",{name:"C",exact:true}).click();
    if(await scratch.getByRole("searchbox").inputValue()!=="typed but not sent")throw new Error("A letter jump cleared the unsent query");
    await scratch.getByRole("searchbox").fill("Keyboard request");
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    if(await scratch.locator(".search-band").evaluate(bar=>getComputedStyle(bar).position)!=="sticky")throw new Error("Search bar does not stay with the results");
    await scratch.locator("main").click({position:{x:2,y:2}});
    await scratch.keyboard.press("/");
    if(!await scratch.getByRole("searchbox").evaluate(input=>input===document.activeElement))throw new Error("/ does not focus search");
    await scratch.keyboard.press("ArrowDown");
    if(!await scratch.locator(".lecture-link").first().evaluate(link=>link===document.activeElement))throw new Error("Down from search does not reach the first lecture");
    await scratch.keyboard.press("ArrowUp");
    if(!await scratch.getByRole("searchbox").evaluate(input=>input===document.activeElement))throw new Error("Up from the first lecture does not return to search");
    await scratch.emulateMedia({colorScheme:"dark"});
    const dark=await scratch.evaluate(()=>getComputedStyle(document.body).backgroundColor);
    await scratch.emulateMedia({colorScheme:"light"});
    if(dark==="rgb(255, 255, 255)")throw new Error("Dark mode does not follow the device setting");
    await scratch.getByRole("button",{name:"Clear search",exact:true}).click();
    await scratch.evaluate(()=>{window.__uxRequests=[];window.__uxReplies=0;});
    await scratch.getByRole("searchbox").fill("First request");
    await scratch.locator("form").evaluate(form=> {
      form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
      form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
    });
    if(await scratch.evaluate(()=>window.__uxRequests.length)!==1)throw new Error("Duplicate submissions start duplicate worker jobs");
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    await scratch.getByRole("radio",{name:"Hybrid (adds meaning)"}).check();
    if(await scratch.evaluate(()=>window.__uxRequests.at(-1).mode)!=="hybrid")throw new Error("Mode change did not rerun the search");
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    await scratch.setViewportSize({width:390,height:844});
    const before=(await scratch.getByRole("button",{name:"Search",exact:true}).boundingBox()).width;
    await scratch.getByRole("searchbox").fill("Slow request");
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    const during=(await scratch.getByRole("button",{name:"Search",exact:true}).boundingBox()).width;
    if(Math.abs(before-during)>.5)throw new Error("Loading moves the search field");
    await scratch.getByRole("button",{name:"Use keyword search"}).click();
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    if(!(await scratch.locator(".result-meta").innerText()).includes("Keyword"))throw new Error("Keyword escape did not recover search");
    await scratch.getByRole("searchbox").fill("Clear pending request");
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    await scratch.getByRole("button",{name:"Clear search",exact:true}).click();
    await scratch.waitForFunction(()=>window.__uxReplies===window.__uxRequests.length);
    if(await scratch.locator(".result-row").count())throw new Error("Late reply restored cleared results");
    await scratch.getByRole("searchbox").fill("Recover this query");
    await scratch.evaluate(()=>{window.__uxFail=true;});
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    await scratch.getByRole("button",{name:"Retry search"}).waitFor();
    await scratch.evaluate(()=>{window.__uxFail=false;});
    await scratch.getByRole("button",{name:"Retry search"}).click();
    await scratch.locator(".result-row").first().waitFor();
    if(await scratch.getByRole("searchbox").inputValue()!=="Recover this query")throw new Error("Retry lost the query");
    await scratch.setViewportSize({width:320,height:740});
    if(await scratch.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw new Error("320px page overflow");
    await scratch.emulateMedia({reducedMotion:"reduce"});
    await scratch.getByRole("searchbox").fill("Reduced motion");
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    if(await scratch.locator(".button-spinner").evaluate(el=>getComputedStyle(el).animationName)!=="none")throw new Error("Reduced motion not respected");
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    await scratch.getByRole("searchbox").fill("a".repeat(500));
    await scratch.getByRole("button",{name:"Search",exact:true}).click();
    await scratch.locator(".results-section[aria-busy=false]").waitFor();
    if(await scratch.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw new Error("Long query or title breaks narrow layout");
  } finally {await scratch.close();}
  return {passed:true,checks:["clear input","clear results","restore focus","shared link restores search","first-search mode switch","mode change updates URL","clear resets URL","Back restores search","Forward returns home","letter jump keeps unsent query","sticky search bar","/ focuses search","arrow keys through results","dark mode follows device","duplicate submission guard","mode rerun","stable loading width","keyword escape","late reply ignored","retry preserves query","320px layout","reduced motion","long query/title layout"]};
}
