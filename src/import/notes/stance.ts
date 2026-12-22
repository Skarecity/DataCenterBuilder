/**
 * Whether the notes say a thing exists, is ruled out, is only planned, is gone, or is in doubt.
 * Getting this wrong puts equipment on screen that the client does not own, so when a cue is present it wins.
 */
export type Stance = 'is' | 'no' | 'plan' | 'was' | 'maybe'

const OWNED = /\b(?:their|our|its|his|her|your|existing|current|present|today's|this|that|these|those|same)\s+(?:[\w.-]+\s+){0,2}$/i
const THE = /\bthe\s+(?:[\w.-]+\s+){0,2}$/i
const VERB = /\b(?:is|are|was|were|has|have|had|runs?|ran|goes|go|uses?|gets?|sits?|lives?|holds?|hosts?|replicates?|serves?|does|do|will|would|can|could|came|went|stays?|keeps?)\b|n't\b/i

const JOIN = new RegExp([
  ';', String.raw`\s(?:but|however|although|though|while|whereas|because|so(?: that)?|except|instead of|which|who|where)\s`, String.raw`\s[-\u2013\u2014]+\s`, String.raw`:\s`, String.raw`[.!?]\s`,
  String.raw`,\s+(?=(?:and |but |or )?(?:an?|the|they|we|it|its|is|are|two|three|four|five|six|seven|eight|\d|one|both|all|our|their|this|that|with|which|nightly|weekly|daily|hourly|everything|nothing|no|never|not|none|only|just|currently|now|also|then|last|rpo|rto|did|does|do|has|have|had|was|were)\b)`,
  String.raw`,\s+(?=(?:out of|past|due|end of) )`, String.raw`,\s+(?=(?:[\w'-]+\s+){1,3}(?:goes|go|is|are|runs?|uses?|has|have|gets?|replicates?|backs?|sits?|comes?)\b)`,
  String.raw`\sand\s+(?=(?:they|we|it|he|she|there|nothing|no|never|not|nobody|is|are|has|have|had|was|were|runs?|goes|go|uses?|also|then|now|replicates?|just)\b)`,
].join('|'), 'gi')

const MAYBE = /\b(?:not (?:entirely |quite |100% )?(?:sure|certain|clear)|unsure|unclear|unknown|(?:don't|do not|doesn't|does not|didn't|nobody|no ?one) (?:really |actually )?knows?|maybe|perhaps|possibly|might (?:already )?have|may (?:already )?have|wonder(?:ing)?|whether|if (?:they|we|there)|tb[cd]|to (?:be )?confirm(?:ed)?|need to (?:check|ask|confirm)|check (?:if|whether)|ask(?:ed|s|ing)? (?:if|whether)|ask about)\b/i
const NO = /\b(?:no|without|nothing (?:in|on|at)|lacks?|lacking|missing|zero|neither|nor|none of|never|not|nothing|cannot|instead of|rather than|absence of)\b|n't\b/gi
const HAVING = /^\s*(?:(?:really|actually|currently|yet|even|ever|have|has|had|having|own|owns|owned|use|uses|used|using|run|runs|running|got|get|any|an?|much|need|needs|want|buy|bought|include|see|do|doing|done|set up|setting up|turned on|turn on|switched on|enabled?|configured?|implemented|deploy(?:ed)?|install(?:ed)?|licen[cs]ed?|purchased|activated|formal|real|proper|such|other|second|spare|redundant|additional|working|current|separate|of|kind|sort|type|form)\s+)*(?:(?!\w+(?:ed|ing)\s|(?:replicate|mirror|test|protect|patch|monitor|encrypt|support|cover|touch|back)\s)[\w.-]+\s+){0,1}$/i
const GONE = String.raw`replaced|retired|decommissioned|scrapped|sold|removed|switched off|turned off|shut down|thrown out|taken out|unplugged|disposed of|ripped out|shelved|cancel+ed|dropped|binned|traded in|(?:handed|given|gave|sent|shipped) back|recycled|junked|torn (?:down|out)|tore (?:down|out)|killed(?: off)?|powered (?:down|off)|pulled out|thr(?:ew|own) away|threw out|chucked|phased out|swapped out|written off|decom+(?:ed|'d)?|got shot of|took out`
/** "FS9200 recycled.", "V5000 - decom, waiting on pickup", "the S814 went last year". What "went in last January" is there. */
const DIRECT_GONE = new RegExp(String.raw`^s?\s*(?:[-\u2013\u2014(:,]\s*)?(?:now\s+|since\s+|already\s+)?(?:recycled|binned|scrapped|decom(?:m|missioned|med)?|retired|sold|gone|removed|traded in|written off)\b(?!\s+(?:disks?|drives?|the|our|their|an?)\b)|^\s*(?:(?!when|after|before|as|once|which|that|and)[\w-]+\s+){0,2}went\s+(?:in\s+(?:early\s+|late\s+|mid-?\s*)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|(?:19|20)\d\d|q[1-4]|the\s+(?:spring|summer|fall|autumn|winter))|last\s+\w+|away\b|out\b(?!\s+(?:of|to|on))|back\s+to|to\s+(?:the\s+)?(?:scrap|recycl|skip|auction))|^\s*(?:is|are|was|were)\s+(?:\w+\s+){0,4}(?:waiting (?:for|on)|awaiting) (?:pick-?up|collection|disposal)`, 'i')
/** "They turned MIMIX off" */
const SPLIT_GONE = /\b(?:turned|switched|shut|took|ripped|pulled|threw|traded|tore|powered|gave|sent|handed|phased|kicked)\s+(?:(?:the|their|our|its|that|this|all|old|whole)\s+)*$/i, PARTICLE = /^s?\s+(?:off|out|down|away|back)\b/i
/** "An FS5200, scratch that, an FS7300": said by mistake and taken back in the same breath. */
const SLIP = /^\s*[,.;\u2013-]?\s*(?:(?:no|oh|wait|hang on|actually|well)[,.]?\s+)*(?:(?:scratch|strike|forget|ignore) that\b|that (?:was|is|'s) (?:another|a different|yesterday's|someone else|somebody else|the other|the wrong|the last|the previous)\b|(?:sorry|i mean|make that|correction|or rather|i meant)\b[,:]?\s*(?:it's |that's )?(?:an?|the|one|two|three|four|five|six|\d+x?)?\s*(?:[A-Za-z]+\s+){0,2}[A-Za-z-]*\d)/i
const PASSIVE_GONE = new RegExp(String.raw`^[^,;]{0,40}?\b(?:(?:was|were|has been|have been|had been|got|since been|been)\s+(?:\w+ly\s+|then\s+|since\s+|already\s+)?(?:${GONE})|(?:is|are) (?:now |long )?(?:gone|history|retired|decommissioned)|went away|no longer (?:in use|used|running|there|exists?|in place|active|installed))\b`, 'i')
const ACTIVE_GONE = new RegExp(String.raw`\b(?:${GONE}|ditched|got rid of|moved (?:off|from|away from)|migrated (?:off|from|away from)|came (?:off|from)|switched from|upgraded from|went from|stopped using|no longer (?:use|have|run|own|need|using|running|has|uses|runs)|(?<!\b(?:is|are|was|were|be|being|been|get|gets|getting) )(?<!'(?:s|re) )used to (?:have|run|use|be|own|do|replicate|back up|mirror|\w+)|took over from|previously|formerly|historically|originally|(?:years|months) ago|in the past|(?<!\b(?:has|have|had|having) )(?<!'(?:ve|d|s) )\b(?:had|ran|owned) (?:an?|two|some|one|their|the|on)?)\b`, 'gi')
const UNTIL = /^[^,;]*\buntil (?:last|recently|\d{4}|this|the end|early|late|a few|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i

const PLAN = /(?:'d (?:really |also )?(?:like|love|prefer|want))\b|\b(?:floated|think(?:ing)? (?:about|of|on)|thought about|look(?:ing|ed|s)? (?:at|into|to|for|hard at)|consider(?:ing|ed|s)?|evaluat(?:e|ed|es|ing)|assess(?:ing)?|plan(?:s|ning|ned)?|want(?:s|ed|ing)?(?! to say\b)|wish(?:es|ing)?|would (?:like|love|prefer)|like to|hop(?:e|es|ing)|going to|intend(?:s|ing)?|propos(?:e|ed|es|al|ing)|quot(?:e|ed|es|ing)|(?:pricing|prices?) (?:for|on)|budget(?:ed|ing)?|interest(?:ed)? in|explor(?:e|es|ing)|recommend(?:ed|ing|s)?|wish ?list|on order|ordered|eventually|someday|one day|in (?:the )?future|roadmap|pitch(?:ed|ing)?|ask(?:ed|ing)? (?:about|for)|keen (?:on|to)|open to|talk(?:ed|ing|s)? (?:about|of)|curious about|short-?list(?:ed)?|(?<!clinical )trial(?:l?ing|l?ed)?|poc of|proof of concept|demo(?:s|ed)? of|demo(?:ed|'d|ing)|pilot(?:ing|ed)?|priced|costed|test[- ]?(?:drove|driven|driving)|kicked the tires on|tried(?: out)?(?! to)|next step|need(?:s|ed)?|require[sd]?|should have|ideal(?:ly)?|discuss(?:ed|ing)?|potential(?:ly)?|migrat(?:e|ing) to|mov(?:e|ing) to|to replace)\b/gi
const MODAL = /\b(?:will|'ll|could|should|would|might|may|can)\b/gi
const ACQUIRE = /\b(?:add|buy|get|go|move|put|install|deploy|implement|use|replace|need|have|upgrade|migrate|switch|build|introduce|bring|be an?|be on|become|land|arrive|consolidate|adopt)\b/i
const KEEPS = /\b(?:replac(?:e|es|ing)|retir(?:e|es|ing)|get(?:ting)? (?:off|rid of|out of|away from|more (?:from|out of))|mov(?:e|ing) (?:off|from|away from)|migrat(?:e|ing) (?:off|from|away from)|com(?:e|ing) off|decommission(?:ing)?|upgrad(?:e|ing)(?: from)?|refresh(?:ing)?|consolidat(?:e|ing)|phas(?:e|ing) out|swap(?:ping)?(?: out)?|expand(?:ing)?|extend(?:ing)?|grow(?:ing)?|patch(?:ing)?|protect(?:ing)?|replicat(?:e|ing)|mirror(?:ing)?|back(?:ing)? up|test(?:ing)?|keep(?:ing)?|reuse|re-use|mov(?:e|ing)|migrat(?:e|ing)|for|lose|losing|off|from|about how|fix(?:ing)?|automat(?:e|ing)|manag(?:e|ing)|connect(?:ing)?|attach(?:ing)?)(?<!\b(?:quote[sd]?|quoting|pricing|prices?|proposals?|ask(?:s|ed|ing)?|looking) for)\s+(?:(?:the|their|our|its|all|both|old|aging|ageing|older|existing|current|remaining|whole|entire|on|of)\s+)*$/i
const TOWARDS = /\b(?:to|onto|into|with|by|at|about|of|like|in|considering|evaluating|exploring|discussing|quoting|quoted|proposed|proposing|wants?|for)\s+(?:the|their|our|an?)?\s*(?:[\w.-]+\s+){0,2}$/i
const PLANNED_AFTER = /^[^,;:]{0,30}?(?:\b(?:is|are|being|as)\s+)?(?:\b(?:planned|proposed|being considered|considered|under (?:consideration|evaluation|review|discussion)|being evaluated|on order|ordered|on the (?:roadmap|wish ?list|way|horizon|table|list)|coming|arriv(?:es|ing)|budgeted|quoted|in the (?:future|pipeline)|a possibility|an option|to be installed|to come|some ?day|eventually)\b|\b(?:next|later this) (?:year|quarter|month|week|spring|summer|autumn|fall|winter|fiscal)\b|\bin (?:Q[1-4]|H[12]|20(?:2[7-9]|[3-9]\d))\b)/i
/** "Responses shall include support for Commvault": what a tender asks of the bidder, not what is there. */
const BID = /\b(?:contractors?|bidders?|suppliers?|vendors?|offerors?|proposers?|respondents?|tenderers?|responses?|proposals?|bids?|submissions?|quotations?|(?:proposed|new|offered) (?:solution|system|platform))\s+(?:may|shall|must|should|will|can|could)\b/i
/** "what an E1180 would look like" */
const WOULD = /^[^.;,]{0,20}?\b(?:would|might|could) (?:look|cost|take|mean|give|do|bring|help|be like)\b/i
/** "Kubernetes is something the dev teams keep asking about", "PowerVS keeps coming up". */
const TALKED_OF = /^[^,;:]{0,24}?(?:\b(?:is|are|was|were)|'s)\s+(?:also\s+|just\s+)?(?:something|a thing|a topic|what|one of the things|on (?:their|the|his|her) (?:mind|radar))\b[^.;]{0,60}?\b(?:ask\w*|talk\w*|think\w*|look\w*|want\w*|like[sd]?|mention\w*|interest\w*|consider\w*|explor\w*|rais\w*|mind|radar)\b|^[^,;:]{0,12}?\b(?:keeps?|kept) (?:coming up|being (?:raised|mentioned|asked))\b|^[^,;:]{0,12}?\b(?:came|comes|has come) up (?:in|as|a few|several|again|more than)\b/i
/** "An ad for Commvault", "heard good things about Zerto", "got a price from Veeam": about a product, and no sign that it is there. */
const HEARSAY = new RegExp(String.raw`\b(?:(?:ads?|adverts?|advertisements?|brochures?|leaflets?|flyers?|webinars?|demos?|demonstrations?|presentations?|pitch(?:es)?|quot(?:es?|ations?)|proposals?|pricing|prices?|(?<!clinical )trials?|pocs?|proofs? of concept|evaluations?|articles?|white ?papers?|case stud(?:y|ies)|sales (?:calls?|visits?))\s+(?:for|of|on|about|from|by|with)|(?:ads?|adverts?|brochures?|flyers?)\s+(?:said|says|shows?|showed|claims|claimed|lists|listed)|(?:heard|hears?|read|reads)\s+(?:(?:only|a lot|lots|some|good|great|nice|things|stuff|bits|up)\s+){0,3}(?:about|of))\s+(?:(?:something called|an?|some|this)\s+)?(?:[\w.-]+\s+)?$`, 'i')
/** "Commvault was trialed last spring", "Zerto gave us a demo", "Veeam brochures". */
const PITCHED = /^\s+(?:(?:was|were|got|gets|(?:has|have|had|is|are) (?:only |just )?(?:been|being))\s+(?:only\s+|also\s+|just\s+|once\s+|briefly\s+)?(?:evaluated|triall?ed|demo(?:ed|'d|nstrated)|pitched|quoted|presented|priced|costed|looked at|tried(?: out)?|piloted|short-?listed|shown|mentioned|recommended|suggested|offered|(?:the |a |our )?(?:close )?(?:runner-?up|second choice)|too expensive)\b|(?:showed|told|called|e-?mailed|contacted|approached|visited|pestered)\s+(?:us|them|me)\b|reached out\b|(?:keeps?|kept) (?:calling|e-?mailing|pestering|chasing|contacting|visiting)\b|came second\b|lost (?:out|the (?:deal|bid))\b|(?:also\s+|just\s+|recently\s+)?(?:demoed|demo'd|pitched|quoted|presented|gave (?:us|them|me|everyone) an? (?:\w+ )?(?:demo\w*|presentation|quote|pitch|talk|trial)|came (?:in|by|over|round) (?:to|and) (?:present|demo\w*|pitch|talk|show)\w*|(?:keeps? |kept )?(?:sent|sends|sending) (?:us|them|me|over)\b)|(?:brochures?|ads?|adverts?|leaflets?|flyers?|webinars?|demos?|demonstrations?|quotes?|quotations?|trials?|evaluations?|pocs?|proofs? of concept|pilots?|proposals?|pricing|pitch|sales (?:rep|guy|people|team|person|call))\b(?!\s+(?:environment|system|servers?|lpars?|partitions?|data|instance|box|company)))/i
const AT_A_SHOW = /^[^.;,]{0,24}?\s(?:at|during)\s+(?:an?|the|our|last year's|this year's)\s+(?:[\w-]+\s+){0,2}(?:shows?|conference|expo|events?|webinar|user group|booth|summit|fair|meetup)\b(?!\s+(?:cent(?:er|re)|rooms?))/i
/** "A partner showed us Cohesity", "our reseller is pushing Rubrik": somebody else's opinion, not something that was seen running here. */
const OUTSIDER = String.raw`(?:partners?|vendors?|resellers?|suppliers?|reps?|sales\w*|consultants?|integrators?|someone|somebody|msp|distributors?|friends?|colleagues?|peers?|cousin|brother|neighbou?rs?|competitors?|account (?:managers?|teams?|exec\w*|reps?)|boss|cio|cfo|director|auditors?|analysts?|gartner)`
const TOLD = new RegExp(String.raw`\b${OUTSIDER}\b[^.;]{0,30}?\b(?:show(?:ed|n|s|ing)?|told|tells|mention\w*|present\w*|push\w*|pitch\w*|suggest\w*|recommend\w*|offer\w*|talk\w*|rav\w*|propos\w*|demo\w*|likes?|loves?|swears?|bring\w* up|brought up|sells?|selling)\s+((?:[\w'-]+\s+){0,3})$`, 'i')
/** "Our sister company uses Rubrik", "he ran it at his old job": there, but not here. */
const ELSEWHERE = /\b(?:(?:sister|parent|another|other|former|previous|holding|neighbou?ring|a different)\s+(?:bank|hospital|insurer|utility|retailer|manufacturer|city|county|council|university|client|customer|account|shop|company|companies|firms?|employers?|subsidiar(?:y|ies)|divisions?|business)|competitors?|friends?|neighbou?rs?|peers?)\b[^.;]{0,24}?\b(?:uses?|runs?|has|have|bought|went with|(?:is|are) on|swears? by)\s+((?:[\w'-]+\s+){0,2})$/i
/** "GDPS Continuous Availability - another bank has it, they don't" */
const THEIRS = /^[^.;]{0,40}?(?:[-\u2013\u2014,:]|\bis what|\bis something)\s+(?:our |their |the |an?)?(?:sister|parent|another|other|neighbou?ring|a different|competitor)\s*(?:bank|hospital|company|firm|customer|client|account|division|business|shop)\b[^.;,]{0,24}?\b(?:has|have|uses?|runs?|bought|got)(?: it| one| that| them|\b(?=\s*(?:$|[.,;])))/i
const OLD_JOB = /^[^.;]{0,30}?\b(?:at|from|in)\s+(?:his|her|their|my|an?)\s+(?:old|last|previous|former|prior)\s+(?:job|company|employer|place|shop|firm|role|life)\b/i
/** "After evaluating Zerto we went with Commvault": the search is over. */
const SETTLED = /\b(?:went (?:with|for)|chose|picked|settled on|bought|ended up (?:with|on|buying)|landed on|decided on|signed with|standardi[sz]ed on)\b/i
const ENDING = /\b(?:support|maintenance|warranty|lease|contract|expir|end|retire|replac|renew|eos|due|refresh|decommission|go(?:es)? away)/i

/** "Systems Programmer | Halloran Bancorp | 2007 - 2019" */
export const JOB = /\b(?:programmer|manager|administrator|admin|engineer|analyst|architect|director|lead|consultant|specialist|operator|developer|technician|officer|head of|supervisor|cio|cto)\b/i
/** What a heading or a leading label such as "Wish list:" says about everything under it. */
export function labelStance(label: string): Stance | null {
  const t = label.toLowerCase()
  if (/\b(?:did(?:n't| not) see|hearsay|rumou?rs?|heard)\b/.test(t)) return 'maybe'
  if (/^(?:certifications?|certs?|(?:technical |key |core )?skills?|interests?|education|training|awards?|hobbies|publications|languages|expertise|courses|qualifications|endorsements|references|previous experience|also worked with)\b/.test(t)) return 'maybe' // what a person knows is not what a client owns
  if (/\b(?:19|20)\d\d\s*(?:-|\u2013|\u2014|to|until)\s*(?:19|20)\d\d\W*$/.test(t) && JOB.test(t)) return 'was' // a former job in a profile
  if (/\b(?:wish ?list|want(?:s|ed|ing)?|asked (?:for|about)|wish(?:es)?|future|proposed|proposal|roadmap|ideas?|next steps?|considering|looking at|thinking about|plans?|planned|to-?be|target state|options?|opportunit(?:y|ies)|goals?|recommend\w*|evaluating|interested in|aspirations?|asks?)\b/.test(t) && !/\b(?:dr|recovery|backup|continuity) plans?\b/.test(t)) return 'plan'
  if (/\b(?:gaps?|missing|not in place|do(?:es)? not have|don't have|lacks?|lacking|absent|not (?:installed|done|covered)|no)\b/.test(t)) return 'no'
  if (/\b(?:retired|history|previous(?:ly)?|decommissioned|gone|former(?:ly)?|removed|legacy, removed)\b/.test(t)) return 'was'
  if (/\b(?:open (?:questions?|items?|points?)|questions?|to confirm|to check|unknowns?|unclear|tbc|tbd|follow[- ]?ups?|(?:things |items |points )?to (?:chase|find out)|homework|action (?:items?|points?)|actions|loose ends|not sure)\b/.test(t)) return 'maybe'
  return null
}

const lastMatch = (re: RegExp, s: string) => { let m: RegExpExecArray | null = null, x: RegExpExecArray | null; re.lastIndex = 0; while ((x = re.exec(s))) { m = x; if (!x[0]) re.lastIndex++ } return m }

function clauseAt(text: string, at: number): { from: number; to: number; joined: string } {
  let from = 0, joined = ''
  for (const m of text.matchAll(JOIN)) {
    const end = m.index + m[0].length
    if (end <= at) { from = end; joined = m[0] } else if (m.index >= at) return { from, to: m.index + (/[.!?]/.test(m[0]) ? 1 : 0), joined }
  }
  return { from, to: text.length, joined }
}

export function stanceOf(text: string, start: number, end: number, base: Stance = 'is'): Stance {
  // inside brackets: judge the brackets first, then whatever the brackets describe
  const open = text.lastIndexOf('(', start), shut = open < 0 ? -1 : text.indexOf(')', open)
  if (open >= 0 && start > open && (shut < 0 || shut >= end)) {
    const inner = stanceOf(text.slice(open + 1, shut < 0 ? undefined : shut), start - open - 1, end - open - 1)
    if (inner !== 'is') return inner
    const before = text.slice(0, open).trimEnd().length
    return stanceOf(text.slice(0, open), Math.max(0, before - 1), before, base)
  }
  const flat = text.replace(/\([^)]*\)/g, (m) => ' '.repeat(m.length))
  if (/^\s*(?::|=|-|\u2013|\?)\s*(?:no\b(?!\.)|none|nothing|not\b|n\/a|nope|nil|never|zero|missing)/i.test(flat.slice(end))) return 'no' // "UPS: none"
  if (DIRECT_GONE.test(text.slice(end))) return 'was' // "FS9200 (decommissioned)"
  const c = clauseAt(flat, start)
  const own = judge(flat.slice(c.from, c.to), start - c.from, end - c.from, base, flat.slice(end))
  if (own !== 'is') return own
  // "thinking about a FlashSystem, a second switch and PowerVS": the list keeps the first cue
  const next = flat.slice(c.from, c.to), thus = /^,?\s*so$/i.test(c.joined.trim()) && !/\b(?:they|we|it|he|she|i|there|bought|got)\b/i.test(flat.slice(c.from, start)) // "pricing on Power11, so S1122"
  if (c.from > 0 && (thus || (/^,/.test(c.joined.trim()) && !VERB.test(next) && !/^(?:they|we|it|he|she|i)\s/i.test(next)))) {
    const before = clauseAt(flat, c.from - c.joined.length - 1), prior = flat.slice(before.from, before.to)
    const kept = judge(`${prior} , `, prior.length + 3, prior.length + 3, base)
    if (kept === 'plan' || kept === 'was') return kept
  }
  return 'is'
}

/** "S924 or S922?" doubts the machines. "S924, out of maintenance in 2025?" doubts only the date. */
const asked = (clause: string, end: number) => /\?\s*$/.test(clause) && (!/,/.test(clause.slice(end)) || /^\W*(?:is|are|do|does|did|can|could|would|should|has|have|what|which|how|why|who|when|where|any)\b/i.test(clause))
/** "Safeguarded Copy licensed but not configured" is not in use. */
const NOT_YET = /^[^.;,]{0,40}?,?\s+(?:but|though|although|and|just)\s+(?:it(?:'s| is| was| has)?\s+|they(?:'re| are)?\s+|we\s+|that is\s+|is\s+)?(?:(?:still |currently |actually )*(?:not|never|isn't|wasn't|hasn't been|haven't|don't|didn't|no longer)\s+(?:yet |currently |actually |been |being |ever |really )*(?:configured|used|using|in use|set up|enabled|turned on|switched on|installed|deployed|implemented|running|live|activated|racked|connected|active|use)\b|nobody (?:uses|configured|set)|sits? (?:unused|idle on))/i
function judge(clause: string, s: number, e: number, base: Stance, rest = ''): Stance {
  const before = clause.slice(0, s), after = clause.slice(e)
  const the = THE.test(before), owned = OWNED.test(before)
  const known = the || owned

  if (/^[^,;]{0,12}?\b(?:might|may|could)\s+still\s+(?:exist|be\s+(?:there|here|around|somewhere|racked|(?:in|at|on)\s+(?!support|warranty|maintenance|use|service|contract)))/i.test(after)) return 'maybe'
  if (!known && (asked(clause, e) || MAYBE.test(before) || /\b(?:nobody|no one|not) (?:is |was |entirely |quite )*(?:sure|certain)\s*[.?!]?$/i.test(after) || /^\W{0,3}(?:maybe|perhaps|possibly|not sure|tb[cd]|\?)/i.test(after))) return 'maybe'

  if (/^[^,;]{0,30}?\b(?:(?:is|are|was|were|has|have|does|do)(?:n't| not| never)|is still not|not|never)\s+(?:yet |currently |actually |been |being |have |even )*(?:installed|in place|in use|used|configured|deployed|set up|turned on|switched on|enabled|running|licen[cs]ed|implemented|there|present|active|live|purchased|bought|exist|available|an option|on site|here|done|happening)\b/i.test(after)) return 'no'
  if (NOT_YET.test(rest)) return 'no'
  if (SLIP.test(rest)) return 'maybe'
  const no = lastMatch(NO, before)
  if (no) {
    const gap = before.slice(no.index + no[0].length), cue = no[0].toLowerCase()
    if (/^\s*(?:only|just)\b/.test(gap)) { /* "not only" */ } else if (/^\s*longer\b/.test(gap) && cue === 'no') return 'was'
    else if (!owned && !(the && !/\b(?:have|use|using|run|running|got|own)\s+the\s+(?:[\w.-]+\s+){0,2}$/i.test(gap))) {
      const aside = /\b(?:to|of|on|for|from|in|at|with|between|by|against|into|across|over)\s+(?:[\w.-]+\s+){0,2}$/i.test(gap.replace(/\b(?:turn|switch|set|sett)\w* (?:on|up)\b/i, ''))
      if (/\b(?:budget|plans?|money|appetite|interest|need|intention)\b/i.test(gap)) return 'no'
      if (/^(?:not|n't)$/.test(cue) ? /^\s*(?:yet |currently |on |in |at |an? )*$/i.test(gap) || (HAVING.test(gap) && !aside) : !aside && (HAVING.test(gap) || /^(?:no|without|zero|nothing (?:in|on|at)|instead of|rather than|missing|lack\w*)$/.test(cue))) return 'no'
    }
  }

  if (PASSIVE_GONE.test(after) || (PARTICLE.test(after) && SPLIT_GONE.test(before))) return 'was'
  const gone = lastMatch(ACTIVE_GONE, before)
  if (gone) {
    const gap = before.slice(gone.index + gone[0].length), lead = before.slice(0, gone.index)
    const checked = /^ran/i.test(gone[0]) && /^\s+(?:[\w-]+\s+){0,2}(?:checks?|reports?|tests?|audit|assessment|scan|review|workshop|class|training)\b/i.test(after) // "ran an AD health check"
    const passive = /\b(?:be|to be|being|was|were|been|is|are|got|has|gets)\s+(?:\w+ly\s+|then\s+|since\s+)?$/i.test(lead) && /^\s*(?:by|with|in favou?r of)\b/i.test(gap)
    const moved = !/^(?:used to|had|ran|owned|no longer)/i.test(gone[0]) && /\b(?:with|by|to|onto|for|in favou?r of|and (?:now|then))\s/i.test(` ${gap}`)
    const loose = /^(?:had|ran|owned)/i.test(gone[0]) && gap.trim().split(/\s+/).filter(Boolean).length > 3
    if (!checked && !passive && !moved && !loose && !/\b(?:will|to|should|could|would|can|might|be)\s+$/i.test(lead)) return 'was'
  }
  if (UNTIL.test(after) && /\b(?:had|ran|was|were|used|kept|did)\b/i.test(before)) return 'was'

  if (/\brenewal (?:quot\w+|pric\w+|proposals?)\b[^.;]*$/i.test(before) || /^\s+(?:licen[cs]e )?renewal\b/i.test(after)) return base // only what is in use gets renewed
  const talk = TOLD.exec(before) ?? (/\bfor (?:us|them)\b/i.test(after) ? null : ELSEWHERE.exec(before))
  if (talk && !/\b(?:the|their|our|his|her|its|this|that)\b/i.test(talk[1]!)) return 'plan'
  if (!owned && (THEIRS.test(rest) || HEARSAY.test(before) || PITCHED.test(after) || OLD_JOB.test(after) || (AT_A_SHOW.test(after) && !SETTLED.test(before)))) return 'plan'
  if (BID.test(before) && !owned) return 'plan'
  if (KEEPS.test(before)) return base === 'was' || base === 'no' ? base : 'is'
  if (PLANNED_AFTER.test(after) && !owned && !(the && /\bnext|\bin (?:Q|H|20)/i.test(PLANNED_AFTER.exec(after)![0])) && !ENDING.test(after)) return 'plan'
  if (!known && (TALKED_OF.test(after) || WOULD.test(after))) return 'plan'
  const plan = lastMatch(PLAN, before)
  if (plan && !SETTLED.test(before.slice(plan.index)) && !(owned && !TOWARDS.test(before)) && !(the && !TOWARDS.test(before))) return 'plan'
  const modal = lastMatch(MODAL, before)
  if (modal && ACQUIRE.test(before.slice(modal.index)) && !(known && !TOWARDS.test(before)) && /\b(?:to|an?|with|into|onto|in|buy|add|get|install|deploy|implement|use|two|\d+)\s+(?:the\s+)?(?:[\w.-]+\s+){0,2}$/i.test(before)) return 'plan'
  if (base !== 'is' && /\b(?:today|currently|already|now have|at the moment|right now)\b/i.test(clause)) return 'is'
  return base
}
