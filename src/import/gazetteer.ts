import data from './gazetteer.json'

/**
 * Real towns, so that "four R740s in Boise" puts them in Boise, and so that two named places have a distance between them.
 * The list is GeoNames data (geonames.org, CC BY 4.0).
 */
export interface Town {
  name: string
  region: string // a US state such as "OH", "CA-ON" for a Canadian province, or a country code
  lat: number; lon: number
  /** Also an everyday word, a first name or a product word. Take it for a place only when the words around it say so. */
  common: boolean
}

const WORDS = new Set(('edwards liberty manhattan bear bend central cloud commerce concord deal delta enterprise evergreen fate fleet flushing forest gateway golden grants green halfway harbor holiday hope independence industry lakes liberty man metro mobile most nice normal ' +
  'orange pace perm price progress reading reserve sale split stone street sunset surprise temple union university van walker worth young bath ash battle cork hull rugby sandy sunrise summit franklin fusion epic phoenix power oracle vista ' +
  // first names
  'allen alexandria arnold ashley aurora austin bethany beverly bradley bryan burton carson charlotte chester clinton douglas eden elizabeth eugene florence gary grant helena jackson kent kyle lawrence leo lincoln logan lucia madison marion ' +
  'marshall martin mason maria milan morgan nelson norman oliver paris parker quincy randolph raymond regina santiago savannah scott selma sharon shelby sidney sophia stanley stuart sydney taylor troy tyler vernon victoria vincent warren wayne wesley ' +
  // words, first names and family names that a note uses far more often than the town
  'abram ada addison adrian ajax alabaster alamo albion aldridge alhambra alice alliance alma aloha alpine alton altus alvin americus ames amos anaconda anand anderson andrews angleton angus anna antelope anthem anthony apex ' +
  'appleton arab arcadia archway armenia ascot ashford ashland august augusta avon badger baker baldwin bali banda banning barking barnet barre barrie barry bartlett bayside beacon beatrice bell bellwood belmont belton bender ' +
  'bentley benton bethel beverley bingham blackburn blackwood blaine blanchard bolton bonita boone bountiful bourne bowen bowie brandon branson brant brazil brent brentwood brewer brooks brookside bryant buckeye buckley buda burke ' +
  'burley bury butler butte cabot cadillac caledonia calhoun cali callaway cameron campbell canton canyon carlisle carmel carney carroll carver cary casino casper ceres chandler chanda chaparral chard chas chatham chelsea cheney ' +
  'chico chino cicero citrus clark clarkson clay clayton clifton clive clovis clute cocoa cody college columbine comber compton concordia conway corning corona coronado cortez cortland craig cranston crete cromwell crook crosby ' +
  'crystal cypress dalton daphne darby darwin davidson davie davis delaware delmar deming dent derry dickinson dickson diss dixon donna downey draper dudley dumas duncan dunn dyer eagle easton eastwood eaton echelon economy edison ' +
  'edmond edmonds elko elon elwood ely emerald ennis epping erskine essex estelle eunice eureka evans everett ewing fairfax fairmont fallon felling fenton ferguson festus fife fillmore findlay firestone fishers flint florin foley ' +
  'folsom forbes fords forster fortuna fountain frankfort fraser frederick fredonia friendly fulton gardner garfield garland garner garrison gautier gilbert gillette girard gladstone godfrey gonzales gonzalez goodyear gore goshen ' +
  'grafton graham granger grapevine grays greece greenwood greer gresham griffin griffith grimes grove groves guthrie hale hamilton hamm hammond hampton harlow harrison hartley harvard harvey hassan hastings hayden hayes hays ' +
  'hazelwood heath henderson hercules hereford hermitage hernando hewitt hickory highland hilliard hinton hitachi hobart hobbs holden holland hollis hollywood holt homestead hook hooper hoover hopkins howard howell hudson hugo ' +
  'humble huntley huron hurricane hurst hyde imperial indiana indio irvine irving jamaica jasper jefferson jenks jennings jericho jerome johnston jupiter justice kearney keller kendall kenner kenton keystone kirby laurel lawton ' +
  'layton leander lebanon leek leigh leland liberal linda linden lindsay lisle lockhart lombard lorton lowell ludlow lyndon lynn lyons mack madera magna magnolia malvern mango mansfield marathon march marco margate marianna marina ' +
  'marlow martinez matthews mayfield maynard mayo melrose mentor mercedes mercier meridian merrick merrill mesa mesquite mexico midway milford millis milton mission mitchell moe mold monroe moody moore morris morton mound murphy ' +
  'murray mustang napoleon nevada newman newton norton norwood oakley olney ontario orchards oregon ozark pacifica palestine palmer panama par paradise paramount parkway parsons patterson payson peabody pearl pelham pembroke perry ' +
  'peru petal pierre pitman plainview plover plum pontiac poole portage powell prescott preston prospect prosper pryor queens ramona ramsey republic revere rialto ridge rifle ripley robinson rochelle rodeo rogers roma romulus ' +
  'roosevelt rosario roscoe roy rutland rye salina saline sanford savage savoy seaside sebastian selden seminole seneca severn seymour shaw sheridan sherman sherwood shirley simcoe snyder somers somerset southside spalding sparks ' +
  'sparta speedway spencer spring stafford stanford stanton sterling stirling stow sturgis suffolk sulphur sumner superior surrey sussex sutton swords sycamore sylvania taft taylors terrace terrell thompson thorne thornton tiffin ' +
  'tipton tracy trail triangle tring trinidad trinity tucker upland vail valley vaughan vernal villas vineyard vinton wagoner waldorf walnut ware warwick waverly wayland webster wells weston whistler whitehall whitman whitney ' +
  'whittier wilson wilton winder winslow winston winthrop woodward wright wyndham wyoming york yukon zion overland hope male mary nice clear home point mills falls bay lake park plains hills university park university city state ' +
  'college central city').split(' '))
/** Three letters, or four in a place far away, are nearly always something else: "Man", "Van", "Safi". */
const SHORT_BUT_KNOWN = new Set('lima pune oslo rome lyon bonn kyiv riga brno cork graz linz bern kiel metz doha kobe erie reno waco yuma troy ames enid lodi hove rhyl'.split(' '))
const doubtful = (k: string, region: string, lat: number, lon: number) => WORDS.has(k) || k.length < 4 || (k.length < 5 && region.length === 2 && !SHORT_BUT_KNOWN.has(k) && !/^(?:GB|IE|AU|NZ|NL|BE|FR|ES|IT|SE|NO|DK|FI|PL|CH|AT)$/.test(region) && !(US.has(region) && lat > 18 && lon < -66)) // "IN" is Indiana and India
const US = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '))

const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.']/g, '').replace(/-/g, ' ').replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').replace(/\bfort\b/g, 'ft').replace(/\s+/g, ' ').trim()

let index: Map<string, Town[]> | undefined
let longest = 1
function towns() {
  if (index) return index
  index = new Map()
  for (const line of data.places.split('\n')) {
    const [name = '', region = '', lat, lon] = line.split('|'), k = key(name), town: Town = { name, region, lat: +lat!, lon: +lon!, common: doubtful(k, region, +lat!, +lon!) }
    const had = index.get(k); if (had) had.push(town); else index.set(k, [town])
    longest = Math.max(longest, k.split(' ').length)
  }
  return index
}

/** Airport codes people use as names for a site. Left out are codes that mean something else here, such as SAN, LAN, MAN and EDI. */
const AIRPORTS: Record<string, [string, string]> = {
  ATL: ['Atlanta', 'GA'], AUS: ['Austin', 'TX'], BNA: ['Nashville', 'TN'], BOS: ['Boston', 'MA'], BWI: ['Baltimore', 'MD'], CLE: ['Cleveland', 'OH'], CLT: ['Charlotte', 'NC'], CMH: ['Columbus', 'OH'], CVG: ['Cincinnati', 'OH'], DEN: ['Denver', 'CO'],
  DFW: ['Dallas', 'TX'], DSM: ['Des Moines', 'IA'], DTW: ['Detroit', 'MI'], ELP: ['El Paso', 'TX'], EWR: ['Newark', 'NJ'], IAD: ['Ashburn', 'VA'], IAH: ['Houston', 'TX'], JAX: ['Jacksonville', 'FL'], JFK: ['New York City', 'NY'], LAS: ['Las Vegas', 'NV'],
  LAX: ['Los Angeles', 'CA'], MCI: ['Kansas City', 'MO'], MCO: ['Orlando', 'FL'], MEM: ['Memphis', 'TN'], MIA: ['Miami', 'FL'], MKE: ['Milwaukee', 'WI'], MSP: ['Minneapolis', 'MN'], MSY: ['New Orleans', 'LA'], NYC: ['New York City', 'NY'], OKC: ['Oklahoma City', 'OK'],
  OMA: ['Omaha', 'NE'], ORD: ['Chicago', 'IL'], PDX: ['Portland', 'OR'], PHL: ['Philadelphia', 'PA'], PHX: ['Phoenix', 'AZ'], PIT: ['Pittsburgh', 'PA'], RDU: ['Raleigh', 'NC'], RIC: ['Richmond', 'VA'], SEA: ['Seattle', 'WA'], SFO: ['San Francisco', 'CA'],
  SJC: ['San Jose', 'CA'], SLC: ['Salt Lake City', 'UT'], STL: ['St. Louis', 'MO'], TPA: ['Tampa', 'FL'], TUL: ['Tulsa', 'OK'], YUL: ['Montreal', 'CA-QC'], YVR: ['Vancouver', 'CA-BC'], YYC: ['Calgary', 'CA-AB'], YYZ: ['Toronto', 'CA-ON'],
  AKL: ['Auckland', 'NZ'], BHX: ['Birmingham', 'GB'], BRS: ['Bristol', 'GB'], ABQ: ['Albuquerque', 'NM'], GRR: ['Grand Rapids', 'MI'], ICT: ['Wichita', 'KS'], TUS: ['Tucson', 'AZ'], YOW: ['Ottawa', 'CA-ON'], LGA: ['New York City', 'NY'], CDG: ['Paris', 'FR'], DUB: ['Dublin', 'IE'], FRA: ['Frankfurt am Main', 'DE'], GLA: ['Glasgow', 'GB'], HKG: ['Hong Kong', 'HK'], LHR: ['London', 'GB'], MEL: ['Melbourne', 'AU'], SYD: ['Sydney', 'AU'], ZRH: ['Zurich', 'CH'],
}
/** What people write for a longer name. */
const SHORT: Record<string, string> = { mpls: 'minneapolis', philly: 'philadelphia', indy: 'indianapolis', chi: 'chicago', nyc: 'new york city', 'new york': 'new york city', vegas: 'las vegas', 'st paul': 'st paul', frankfurt: 'frankfurt am main', okla: 'oklahoma city', brum: 'birmingham', antwerp: 'antwerpen', bangalore: 'bengaluru', berne: 'bern', cologne: 'koln', ghent: 'gent', gothenburg: 'goteborg', nuremberg: 'nurnberg', 'quebec city': 'quebec', stoke: 'stoke on trent', slc: 'salt lake city', 'dallas ft worth': 'dallas', 'dallas/ft worth': 'dallas', kc: 'kansas city' }

const pick = (list: Town[] | undefined, region?: string) => list && (region ? list.find((t) => t.region === region || t.region === `CA-${region}`) : list[0])

/** The town with this name: the one in `region` when that is given, else the largest. */
export function town(name: string, region?: string): Town | undefined {
  const all = towns(), k = key(name)
  return pick(all.get(k), region) ?? pick(all.get(SHORT[k] ?? ''), region)
}
/** Every town with this name, the largest first: there is a Portland in Oregon and one in Maine. */
export function townsNamed(name: string, region?: string): Town[] {
  const all = towns(), k = key(name), list = all.get(k) ?? all.get(SHORT[k] ?? '') ?? []
  return region ? list.filter((t) => t.region === region || t.region === `CA-${region}`) : list
}
/** The town behind an airport code written in capitals, such as OKC. */
export function airport(code: string): Town | undefined { const a = AIRPORTS[code]; return a && town(a[0], a[1]) }
/** The most words in one name, for looking at a run of words. */
export const longestName = () => { towns(); return longest }

/** Straight line in kilometers. The road, and the fiber along it, is longer. */
export function apart(a: Town, b: Town): number {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)))
}
