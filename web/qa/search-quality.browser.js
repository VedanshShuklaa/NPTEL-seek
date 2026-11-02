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
  check((await page.locator(".headword").innerText()).includes("binary search tree (BST)"),"Expansion not visible");
  await page.getByRole("button",{name:"Use “bounded skew tree” instead"}).click();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  check((await page.locator(".result-row").first().innerText()).includes("VLSI"),"Alternate meaning lost");
  // Regression: an explicit meaning from the old query must not survive manual editing.
  await search("BST insertion");
  check((await page.locator(".headword").innerText()).includes("binary search tree"),"Stale meaning after editing query");
  await search("BST clock synthesis");
  check((await page.locator(".headword").innerText()).includes("bounded skew tree"),"Context ignored");
  await search("BST");
  await page.getByRole("checkbox",{name:"Exact wording"}).check();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  check((await page.locator(".result-row").first().innerText()).includes("bounded skew"),"Literal meaning lost");
  await page.getByRole("checkbox",{name:"Exact wording"}).uncheck();
  await page.locator(".results-section[aria-busy=false]").waitFor();
  const weakLayout = async () => {
    check(await page.locator(".weak-notice").count()===1,"Passing mentions are not labelled as closest matches");
    const order=await page.evaluate(()=>{const s=document.querySelector(".lecture-suggestions"),n=document.querySelector(".weak-notice"),l=document.querySelector(".result-list");return Boolean(s&&n&&l&&(s.compareDocumentPosition(n)&4)&&(n.compareDocumentPosition(l)&4));});
    check(order,"Weak layout must show title suggestions, then the notice, then the rows");
    const link=await page.locator(".lecture-suggestions a").first().getAttribute("href");
    check(link==="https://www.youtube.com/watch?v=4EsJDKLt7yg","Incorrect or fabricated timed lecture link");
  };
  await search("Undecidability");
  await weakLayout();
  await search("djkstra algorithm");
  check((await page.locator(".headword").innerText()).includes("dijkstra algorithm") && (await page.locator(".cross-refs").innerText()).replace(/\s+/g," ").includes("Corrected from djkstra algorithm"),"Typo correction not shown");
  check((await page.locator(".result-row").first().innerText()).includes("Dijkstra"),"Typo did not reach the Dijkstra lecture");
  await search("binary search trees");
  await page.locator(".more-moments summary").first().click();
  check(await page.locator(".more-moments[open] li a").count()>=1,"More moments disclosure is empty");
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
  await weakLayout();
  check(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),"Mobile weak layout overflows");
  return {passed:true,url:page.url(),checks:["BST expansion","alternate meaning","manual-edit reset","contextual BST","literal-only","weak Undecidability layout with untimed suggestions first","typo correction shown","more-moments disclosure","coverage","mobile overflow","hybrid BST","hybrid weak Undecidability"]};
}
