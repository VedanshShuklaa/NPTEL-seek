// Run with the Playwright MCP browser_run_code_unsafe tool's filename option after
// navigating to a static preview. No extra package or production test hook is needed.
async (page) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  await page.reload();
  await page.getByRole("status").filter({hasText:"index is ready"}).waitFor({timeout:15000});
  const search = async query => {
    await page.getByRole("searchbox").fill(query);
    await page.getByRole("button",{name:"Search",exact:true}).click();
    await page.locator(".results-section[aria-busy=false]").waitFor({timeout:90000});
  };
  await search("BST");
  check((await page.locator(".result-row").first().innerText()).includes("Binary Search Trees"),"BST missed intended lecture");
  check((await page.locator(".query-interpretation").innerText()).includes("as binary search tree."),"Expansion not visible");
  await page.getByRole("button",{name:"Use “bounded skew tree” instead"}).click();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  check((await page.locator(".result-row").first().innerText()).includes("VLSI"),"Alternate meaning lost");
  // Regression: an explicit meaning from the old query must not survive manual editing.
  await search("BST insertion");
  check((await page.locator(".query-interpretation").innerText()).includes("as binary search tree."),"Stale meaning after editing query");
  await search("BST clock synthesis");
  check((await page.locator(".query-interpretation").innerText()).includes("as bounded skew tree."),"Context ignored");
  await search("BST");
  await page.getByRole("checkbox",{name:"Use original wording only"}).check();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  check((await page.locator(".result-row").first().innerText()).includes("bounded skew"),"Literal meaning lost");
  await page.getByRole("checkbox",{name:"Use original wording only"}).uncheck();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  await search("Undecidability");
  check(await page.locator(".result-row").count()===0,"Fabricated transcript moment for missing topic");
  const link=await page.locator(".lecture-suggestions a").first().getAttribute("href");
  check(link==="https://www.youtube.com/watch?v=4EsJDKLt7yg","Incorrect or fabricated timed lecture link");
  await page.getByText("About this collection",{exact:true}).click();
  check((await page.locator(".coverage-summary").innerText()).includes("47 of 120"),"Collection coverage not visible");
  await page.setViewportSize({width:390,height:844});
  check(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),"Mobile page overflows");
  await page.getByRole("radio",{name:"Hybrid (adds meaning)"}).check();
  await search("BST");
  check((await page.locator(".result-meta").innerText()).includes("Hybrid"),"Hybrid fell back unexpectedly");
  const titles=await page.locator(".result-row h3").allTextContents();
  check(titles.slice(0,5).some(title=>title.includes("Binary Search Trees")),"Hybrid BST missed intended lecture");
  await search("Undecidability");
  check(await page.locator(".result-row").count()===0,"Known missing transcript replaced by unrelated dense neighbors");
  check(await page.locator(".lecture-suggestions a").count()>=1,"Hybrid lost lecture-title fallback");
  return {passed:true,url:page.url(),checks:["BST expansion","alternate meaning","manual-edit reset","contextual BST","literal-only","untimed Undecidability fallback","coverage","mobile overflow","hybrid BST","hybrid missing-topic guard"]};
}
