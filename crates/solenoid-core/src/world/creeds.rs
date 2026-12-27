//! [[worldbuilding-pack]], [[B15]] leanCore.
//! What religions can be about, each kind from its own beginning, and the words they are told in (`faith.rs`). In braces:
//! {town} and {year} of its beginning, {founder}, {god}, {us} the realm there, {river}, {good} what the ground gives,
//! {more} what the beginning adds, {n} a name for something holy, {count} a small number. {is:was|were} goes with whether
//! {the} is one or many, {are:was|were} with {parent}.

/// What a religion comes of.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Cause {
    Plague,
    Fallen,
    Battle,
    Sign,
    Salt,
    Metal,
    Sea,
    Herd,
    Wood,
    Market,
    Table,
    Height,
    River,
    Emptied,
    Broken,
    Well,
}

/// Something asked or forbidden, and what the ones who quarrel over it call it.
pub(super) struct Rule(pub(super) &'static str, pub(super) &'static str);

pub(super) struct Theme {
    pub(super) cause: Cause,
    /// Of "the Salt Vigil", the first word; and of "the Lamp of Orvane".
    pub(super) marks: &'static [&'static str],
    pub(super) things: &'static [&'static str],
    pub(super) gods: &'static [&'static str],
    pub(super) sacred: &'static [&'static str],
    pub(super) duty: &'static [Rule],
    pub(super) forbid: &'static [Rule],
    pub(super) day: &'static [&'static str],
    /// How it began, for the chronicle, {the} being its name.
    pub(super) began: &'static str,
    /// Where its founder asked to lie.
    pub(super) grave: &'static str,
}

pub(super) const ORDERS: [&str; 12] = [
    "Vigil",
    "Rite",
    "Way",
    "Watch",
    "Companions",
    "Company",
    "Promise",
    "Road",
    "Circle",
    "Word",
    "Fellowship",
    "Silence",
];
/// Last words of a name that is said with "the" before it, besides those above.
pub(super) const SAID_WITH_THE: [&str; 22] = [
    "faith",
    "church",
    "cult",
    "temple",
    "order",
    "path",
    "flame",
    "light",
    "brotherhood",
    "sisterhood",
    "covenant",
    "creed",
    "communion",
    "assembly",
    "court",
    "sun",
    "moon",
    "star",
    "sea",
    "religion",
    "house",
    "lodge",
];
pub(super) const OFFSHOOTS: [&str; 7] = ["Old", "Plain", "Quiet", "Second", "Upper", "Far", "Unlettered"];

pub(super) const THEMES: [Theme; 16] = [
    Theme {
        cause: Cause::Plague,
        marks: &["Shut Door", "Ninth Night", "White Cloth", "Bedside"],
        things: &["Door", "Threshold", "White Cloth"],
        gods: &["the Guest at the Door", "{n} Who Sat Up", "the One Who Knocked Twice"],
        sacred: &[
            "In the plague of {year} {founder} sat up with the sick of {town} and never fell ill, and {god} is said to have sat on the other side of every bed.",
            "{god} went from house to house in {town} in the plague of {year}, and {founder}, who held the lantern, is the only one who saw the face.",
        ],
        duty: &[
            Rule("Nobody is left to die alone: whoever hears of a sickbed takes a turn beside it, and a stranger's bed comes first.", "the turn at a stranger's bedside"),
            Rule("Every house keeps one clean sheet that is never used, for whoever is carried in.", "the sheet kept clean"),
            Rule("A keeper washes the hands of anyone who comes in, and asks no name until it is done.", "washing before names"),
        ],
        forbid: &[
            Rule("No door may be barred from the inside, by day or by night, and thieves know it.", "the ban on barred doors"),
            Rule("Nobody may say that a sick person deserved it, and the fine is a day's digging at the pits.", "the fine for blaming the sick"),
            Rule("The mark on a plague house may be painted over only by those who lived there.", "the painted marks"),
        ],
        day: &[
            "On the night of the first frost every lamp is put out, and everyone sleeps in somebody else's house.",
            "The day the first of the sick got up again is kept with soup, which the youngest serves to the oldest.",
        ],
        began: "{founder}, who had nursed half of {town} through the plague, began to teach {the}.",
        grave: "under a doorstep, to be walked over",
    },
    Theme {
        cause: Cause::Fallen,
        marks: &["Lost Key", "Open Gate", "Empty Chair", "Swept Hall"],
        things: &["Key", "Gate", "Empty Chair"],
        gods: &["the Last Gatekeeper", "the One Who Stayed Behind", "{n} of the Open Gate"],
        sacred: &[
            "When {town} fell in {year} {god} walked out last of all and turned the key, and {founder} found it in the ditch.",
            "{founder} swept the empty hall at {town} every morning after the city fell in {year}, because {god} had asked for it to be ready.",
        ],
        duty: &[
            Rule("Every household keeps a key that fits nothing, and hands it on at a death.", "the key that fits nothing"),
            Rule("Whoever has lost a home is housed for a year and a day, and is not asked how it was lost.", "the year and a day"),
            Rule("A keeper sweeps an empty house once a week, and has to know whose it was.", "the sweeping of empty houses"),
        ],
        forbid: &[
            Rule("Nobody may take the highest seat in a room, so it stands empty, and this has caused trouble with kings.", "the empty high seat"),
            Rule("It is forbidden to cheer a victory, even one's own.", "the silence after a victory"),
            Rule("No wall may be built with the stones of a fallen one.", "the old stones"),
        ],
        day: &[
            "On the day {town} fell they carry everything they own out of doors, and back in again before dark.",
            "On one day in late summer nobody gives an order and nobody takes one, soldiers included.",
        ],
        began: "In the burned streets of {town} {founder} found the first followers of {the}.",
        grave: "outside the gate, facing in",
    },
    Theme {
        cause: Cause::Battle,
        marks: &["Long Roll", "Broken Spear", "Common Grave", "Unsown Furrow"],
        things: &["Roll", "Broken Spear", "Furrow"],
        gods: &["the Counter of the Fallen", "{n} Between the Lines", "the Gray Crow"],
        sacred: &[
            "After the fighting at {town} in {year} {founder} wrote down the dead of both sides in one list, and {god} is the one who reads from it.",
            "{god} walked between the two armies at {town} in {year}, as {founder} saw from the wall, and every spear thrown just then came down broken.",
        ],
        duty: &[
            Rule("Each of them learns by heart the name of one enemy who died, and teaches it to a child.", "the enemy's name"),
            Rule("A soldier who comes home works one season on a farm that lost somebody, whichever side it is on.", "the season's work"),
            Rule("Its keepers go unarmed to any battle within a week's walk, and bury whoever is there.", "the burying of both sides"),
        ],
        forbid: &[
            Rule("Iron may not be sharpened indoors, nor anywhere on the day of a burial.", "the rule of the whetstone"),
            Rule("Nobody may say how many they have killed, and a number said aloud is owed in work.", "the ban on counting kills"),
            Rule("A weapon may be mended, but never given as a gift.", "the ban on given blades"),
        ],
        day: &[
            "At the first plowing they turn one furrow in silence and leave it unsown.",
            "On the day of the battle the whole list is read out from noon, and it now takes until morning.",
        ],
        began: "{founder} buried the dead of {town} from both sides, and those who had helped called themselves {the}.",
        grave: "in the common pit, with no marker",
    },
    Theme {
        cause: Cause::Sign,
        marks: &["Open Book", "Hour Before Dawn", "Open Roof", "Year's Silence"],
        things: &["Sign", "Open Book", "Witness"],
        gods: &["the Sender", "{n} the Sender", "the One Who Meant It"],
        sacred: &[
            "It began with what is written of {year}: \"{more}\" It was {founder} of {town} who said that {god} had meant it for them.",
            "They hold that {god} speaks once and does not repeat it, and that this was the once, in {year}: \"{more}\" {founder} of {town} was listening.",
        ],
        duty: &[
            Rule("Every birth, death and strange light goes into a book that is open to anyone, and to lie in it is the worst thing a person can do.", "the open book"),
            Rule("In each house one stays awake for the hour before dawn, by turns, and tells the rest what happened.", "the hour before dawn"),
        ],
        forbid: &[
            Rule("Nobody may say what a sign means until a year has passed.", "the year's silence"),
            Rule("No roof may be closed all the way, and their houses are cold.", "the gap in the roof"),
        ],
        day: &[
            "When the day of it comes round they sleep out of doors, whatever the weather.",
            "Once in {count} years they all walk to the nearest hill, and wait there until the one beside them has seen something.",
        ],
        began: "{founder} of {town} said what it had meant, and those who agreed became {the}.",
        grave: "with the eyes open",
    },
    Theme {
        cause: Cause::Salt,
        marks: &["Salt", "White Pan", "Brine", "Dry Sea"],
        things: &["Salt", "White Pan", "Salt Lamp"],
        gods: &["{n} of the Salt", "the Dry Grandmother", "the Sea That Left"],
        sacred: &[
            "The salt at {town} is what {god} left behind on going away, and {founder} tasted it in {year} and could not speak for {count} days.",
            "{founder} was lost on the pans at {town} in {year}, and followed {god} home by the sound of salt cracking underfoot.",
        ],
        duty: &[
            Rule("A pinch of salt is put in the hand of anyone who asks for shelter, and until morning they can't be turned out, whatever they have done.", "the pinch at the door"),
            Rule("What is promised over salt is owed by the children too.", "the debts of the children"),
            Rule("Each household gives its salt back to the ground once a year, and goes without until the new moon.", "the saltless days"),
        ],
        forbid: &[
            Rule("Weeping may not be hushed or hidden, and nobody may ask the reason before it is over.", "the rule about weeping"),
            Rule("Salt may be given or traded but never taxed, and keepers have gone to prison over it.", "the untaxed salt"),
            Rule("No meat may be sweetened, and their cooks are pitied for it.", "the ban on sweet meat"),
        ],
        day: &[
            "When the pans turn pink in high summer they work one day for nobody, and throw the salt of it back.",
            "The dead of a whole year are buried together on the day of the great drying, in salt.",
        ],
        began: "{founder} came in off the salt pans at {town} with a story, and {the} began with the {count} who believed it.",
        grave: "in the pans, where nothing rots",
    },
    Theme {
        cause: Cause::Metal,
        marks: &["Deep Lamp", "Third Shaft", "Lower Dark", "Knocking"],
        things: &["Lamp", "Shaft", "Vein"],
        gods: &["the One Below", "{n} Under the Hill", "the Knocker in the Rock"],
        sacred: &[
            "{founder} was {count} days under the rock at {town} in {year}, and came out by following the sound of {god} knocking.",
            "The {good} at {town} is the blood of {god}, who is not dead but asleep, and in {year} {founder} heard the breathing.",
        ],
        duty: &[
            Rule("A share of every find goes back into the ground, and a keeper stands by to see that it is a fair one.", "the share given back"),
            Rule("Each of them spends one night of every year underground without a light.", "the night without a light"),
            Rule("A lamp burns at the mouth of every shaft, and whoever lets it die works a month below.", "the lamp at the shaft"),
        ],
        forbid: &[
            Rule("Whistling is forbidden under any roof of stone, and so is raising the voice.", "the ban on whistling"),
            Rule("What was buried on purpose may not be dug up by anyone, for any reason.", "the ban on digging up"),
            Rule("No debt between them may be paid in {good}.", "the ban on paying in metal"),
        ],
        day: &[
            "On the shortest day the whole town goes down, and the last one up is fed by the others for a year.",
            "A shaft that is closed is given a funeral, with a speech and a cold supper.",
        ],
        began: "{founder} was dug out of the {good} workings at {town} alive, and the diggers were the first of {the}.",
        grave: "in the oldest shaft, as deep as the rope went",
    },
    Theme {
        cause: Cause::Sea,
        marks: &["Harbor Lamp", "Ninth Wave", "Slack Water", "Far Shore"],
        things: &["Lamp", "Net", "Tide"],
        gods: &["the Woman at the Oars", "Old {n} of the Shallows", "the Ninth Wave"],
        sacred: &[
            "{founder} came ashore at {town} in {year}, on a night when no boat could land, and would say only that {god} had done the rowing.",
            "{god} takes one boat in every hundred, and it was {founder} of {town} who made the bargain, in {year}, that it would be no more than one.",
        ],
        duty: &[
            Rule("A lamp is lit in the seaward window every night, and never for one's own boat.", "the lamp for other people's boats"),
            Rule("The first fish of a catch goes to whoever on the quay has least.", "the first fish"),
            Rule("Everyone learns to swim in cold water, the keepers first.", "the cold swim"),
        ],
        forbid: &[
            Rule("Nobody may count the boats as they go out.", "the ban on counting boats"),
            Rule("What the sea brings in may be used but not sold, and customs men dislike them for it.", "the ban on selling wreckage"),
            Rule("The drowned may not be called dead until a year has gone by.", "the year of the drowned"),
        ],
        day: &[
            "At the lowest tide of the year they walk out as far as they can and eat there, and the last to turn back is thought lucky.",
            "The night of the landing is spent on the quay, calling the names of those still out.",
        ],
        began: "{founder} walked up from the harbor of {town} soaked to the skin, and by spring there were enough listeners to call them {the}.",
        grave: "at sea, and the boat with the coffin came back empty with its lamp lit",
    },
    Theme {
        cause: Cause::Herd,
        marks: &["Long Grass", "Gray Mare", "Unshorn", "Next Valley"],
        things: &["Bridle", "Bell", "Halter"],
        gods: &["the Gray Mare", "{n} Who Goes Ahead", "the Drover With No House"],
        sacred: &[
            "{founder} let the reins go in the snow of {year}, and {god} brought the whole herd down to {town} alive.",
            "{god} is always one valley ahead, and {founder} of {town}, who set out to catch up in {year}, sent back a bell and nothing else.",
        ],
        duty: &[
            Rule("Every family keeps one animal that does no work, and watches which way it faces before any journey.", "the idle animal"),
            Rule("A rider who meets one of them on foot gets down, and walks beside them for a mile.", "the mile on foot"),
            Rule("At every camp and inn the animals drink first and the owners last.", "the order of drinking"),
        ],
        forbid: &[
            Rule("No fence may be higher than a person can step over.", "the low fences"),
            Rule("An animal may not be sold to someone the seller has not eaten with.", "the meal before a sale"),
            Rule("Nobody may sleep where they slept the night before a death.", "moving house for a death"),
        ],
        day: &[
            "When the herds go up everyone walks with them as far as the first water, judges and prisoners too.",
            "In the week of the shearing no quarrel may be brought, and the old ones are tied up in wool and burned.",
        ],
        began: "Drovers brought {the} down to {town}, saying that {founder} had it from the herd.",
        grave: "on the drove road, where every herd would pass over",
    },
    Theme {
        cause: Cause::Wood,
        marks: &["Standing Wood", "Low Branch", "Clearing", "Green Shade"],
        things: &["Root", "Branch", "Clearing"],
        gods: &["the Oldest Tree", "{n} in the Leaves", "the One Who Does Not Move"],
        sacred: &[
            "In {year} {founder} asked shelter of a tree at {town} and was refused, politely, by {god}, and the tree still stands.",
            "{god} has one foot in the ground at {town} and has been lifting the other since before there were people, as {founder} worked out in {year}.",
        ],
        duty: &[
            Rule("Whoever fells a tree sits by the stump until evening, and tells it what the wood is for.", "the evening at the stump"),
            Rule("A tree is planted for each child, and each is kept from hearing bad news of the other.", "the birth trees"),
            Rule("Keepers settle a boundary quarrel by standing between the two sides until one gives up, and some have stood for weeks.", "judging by standing"),
        ],
        forbid: &[
            Rule("Wood may not be burned in the year it was cut.", "the year's wait for firewood"),
            Rule("It is forbidden to hurry anyone.", "the ban on hurrying"),
            Rule("No nail may be driven into living wood, nor a rope tied round it.", "the ban on nails"),
        ],
        day: &[
            "On the first day of leaf fall nobody speaks until they have swept somebody else's path.",
            "The longest day is spent sitting still from dawn, and couples have agreed to marry on the strength of it.",
        ],
        began: "Charcoal burners came out of the woods above {town} without their axes, and {founder} told the market about {the}.",
        grave: "under a sapling, unnamed, so that it would not be favored",
    },
    Theme {
        cause: Cause::Market,
        marks: &["Dyed Hand", "Blue Smoke", "Honest Fault", "Stranger's Day"],
        things: &["Smoke", "Dyed Hand", "Cup"],
        gods: &["the Stranger at Market", "{n} of the Blue Hands", "the Smoke That Answers"],
        sacred: &[
            "A buyer with no shadow came to {town} in {year}, paid too much for {good}, and told {founder} things that came true, and that was {god}.",
            "{founder} watched the smoke over {town} in {year} and saw {god} write one word in it, which is told only to the dying.",
        ],
        duty: &[
            Rule("Every seller names the fault in the goods first, so a stall of theirs is the best in any market.", "the honest fault"),
            Rule("The hands are dyed at coming of age, and the color tells whose word can be taken.", "the dyed hands"),
            Rule("At each new moon they burn a pinch of something they would rather have kept.", "the burning of what is dear"),
        ],
        forbid: &[
            Rule("Nobody may haggle on another's behalf.", "the ban on go-betweens"),
            Rule("A secret may be kept but never sold, and spies have lost their living over it.", "the ban on selling secrets"),
            Rule("Perfume is forbidden to all but the old, since a smell must not lie.", "the rule about perfume"),
        ],
        day: &[
            "On the stranger's day everyone wears somebody else's clothes and answers to that person's name.",
            "At the turn of the year all the spice left in a house goes into one pot, and has to be eaten.",
        ],
        began: "{founder}, who traded in {good} at {town}, gave the business away and began to teach {the}.",
        grave: "in the clothes of a stranger, under that stranger's name",
    },
    Theme {
        cause: Cause::Table,
        marks: &["Long Table", "Second Helping", "Buried Jar", "Standing Sheaf"],
        things: &["Table", "Cellar", "Jar"],
        gods: &["the Last Guest", "{n} of the Cellar", "the Hungry One"],
        sacred: &[
            "In the thin winter of {year} {founder} opened the cellars of {town} to everyone, and they did not run dry until {god}, who sat at the far end, got up and left.",
            "{god} came hungry to every house in {town} in {year}, and was fed only at the poorest, where {founder} lived.",
        ],
        duty: &[
            Rule("Every grown person cooks once a month for someone they dislike.", "the meal for an enemy"),
            Rule("Each tenth jar is buried, and dug up only in a famine, which a keeper has to declare.", "the buried jars"),
            Rule("Nobody eats until the oldest quarrel at the table has been told and answered.", "the quarrel before supper"),
        ],
        forbid: &[
            Rule("Food may not be weighed in front of the hungry.", "the ban on scales"),
            Rule("Nobody may drink alone, and an innkeeper sits down with a single guest.", "the ban on drinking alone"),
            Rule("No field may be sown more than {count} years running, whoever owns it.", "the resting fields"),
        ],
        day: &[
            "When the first jar is opened they carry the table out into the road, and whoever comes by is late for wherever they were going.",
            "The last sheaf is left standing with a good coat on it, and whoever needs the coat takes it.",
        ],
        began: "{founder} set a table in the street at {town} and kept it full for {count} days, and those who came every day became {the}.",
        grave: "in the kitchen garden",
    },
    Theme {
        cause: Cause::Height,
        marks: &["Bare Rock", "High Step", "Missing Stone", "Echo"],
        things: &["Stair", "Echo", "High Step"],
        gods: &["the Listener", "{n} of the High Snow", "the One Who Left Off"],
        sacred: &[
            "{founder} climbed above {town} in {year} to shout a grievance, and {god} gave it back a day later in better words.",
            "{god} began a stair above {town} and left off in the middle, and since {year}, when {founder} found the chisel, every keeper has cut one step.",
        ],
        duty: &[
            Rule("Each of them carries one stone uphill every year, and says nothing on the way.", "the stone carried up"),
            Rule("A complaint is shouted from a high place before it is taken to any court.", "the shouting before judgment"),
            Rule("A keeper gives advice only on the day after it is asked for.", "the day's wait for advice"),
        ],
        forbid: &[
            Rule("Nothing may be called finished, and their builders leave out one stone.", "the missing stone"),
            Rule("No house may have more steps to its door than its poorest neighbor's.", "the rule about steps"),
            Rule("Names may not be cut in rock, and those already there are not read aloud.", "the ban on carved names"),
        ],
        day: &[
            "On the first day of snow they climb until they can hear nothing, and stay until they are sure of it.",
            "In the week of the thaw every wall in the country is walked, and each mends a stretch that someone else built.",
        ],
        began: "{founder} came down to {town} after a winter alone on the heights, and {the} began with those who asked why.",
        grave: "above the last tree, under one stone too few",
    },
    Theme {
        cause: Cause::River,
        marks: &["Far Bank", "Slow Water", "Ford", "Carried Load"],
        things: &["Ford", "Bridge", "Far Bank"],
        gods: &["the One on the Far Bank", "{n} Over the Water", "the Slow One"],
        sacred: &[
            "The {river} ran backward at {town} for an hour in {year}, and {founder}, who was halfway over, was spoken to by {god}.",
            "{god} sits on the far bank of the {river} and has never been reached, though in {year} {founder} of {town} got near enough to be waved at.",
        ],
        duty: &[
            Rule("Whoever crosses a bridge carries something over for someone else.", "the carried load"),
            Rule("Every quarrel is told to the river first, and only what is left of it may go to a judge.", "telling the river first"),
            Rule("They keep fords and ferries, and take no toll from anyone going home.", "the free way home"),
        ],
        forbid: &[
            Rule("Nobody may build where they can't hear water.", "the rule about hearing water"),
            Rule("Dams are forbidden, and their millers stand idle one day in {count}.", "the ban on dams"),
            Rule("Nobody may cross back on the same day by the way they came.", "the rule about crossing back"),
        ],
        day: &[
            "On the day of the high water everyone changes banks, and lives until evening in the house they find there.",
            "When the river freezes, the first one across may ask anything of the town within reason, and one of them got a road.",
        ],
        began: "{founder} left off fishing the {river} at {town} and began to teach {the}, mostly to people waiting for the ferry.",
        grave: "on the far bank, and the water was too high to cross for a month",
    },
    Theme {
        cause: Cause::Emptied,
        marks: &["Cold Hearth", "Quiet Street", "Last House", "Kept Fire"],
        things: &["Cold Hearth", "Last House", "Shutter"],
        gods: &["the Caretaker", "{n} Who Kept the Fires", "the Last to Leave"],
        sacred: &[
            "{more} was left empty in {year}, and {founder}, who went back for a spoon, met {god} there keeping the fires in.",
            "{god} will not leave a place that people have left, and {founder} brought the first of the fire from {more} to {town} in {year}.",
        ],
        duty: &[
            Rule("In every street a light is kept in one empty house.", "the light in the empty house"),
            Rule("Once in a life each of them goes back to where their grandparents lived, and asks pardon of whoever is there.", "the walk back"),
            Rule("Wherever they settle they dig the well first, and live in tents until it is lined.", "the well before the house"),
        ],
        forbid: &[
            Rule("The last of anything may not be thrown away.", "the ban on wasting the last"),
            Rule("Nobody may move house without telling the old one why.", "the farewell to a house"),
            Rule("A ruin may not be sold, lived in or laughed at.", "the rule about ruins"),
        ],
        day: &[
            "On the last night of the year they bank their fires, lock up, and walk round the town as if they had left it for good.",
            "The day {more} emptied is kept by leaving a meal half eaten.",
        ],
        began: "People from {more}, which had been left to the weeds, gathered around {founder} at {town} and became {the}.",
        grave: "back in the empty town, by an open window",
    },
    Theme {
        cause: Cause::Broken,
        marks: &["Kept Oath", "Level Table", "Honest Count", "Unpaid"],
        things: &["Oath", "Ledger", "Fair Hand"],
        gods: &["the Auditor", "{n} the Reckoner", "the Fair Hand"],
        sacred: &[
            "When {more} fell apart in {year} nobody came to {town} to say so, and {founder} went on keeping the accounts until {god} came to look them over.",
            "In {year}, when {more} broke up, {founder} of {town} swore to {god} to go on paying what was owed, was ruined by it, and is remembered.",
        ],
        duty: &[
            Rule("Debts to the dead are paid, to their worst enemy if there is no heir.", "the debts to the dead"),
            Rule("Every keeper posts a list of what they own on the door, down to the spoons.", "the list on the door"),
            Rule("An oath is sworn before {count} people who would gain if it were broken.", "the hostile witnesses"),
        ],
        forbid: &[
            Rule("Nobody may swear by anything greater than themselves.", "the ban on great oaths"),
            Rule("A crown may not be looked at directly, which their rulers find hard on portraits.", "looking away from crowns"),
            Rule("Nobody may be made to sign what they can't read, so keepers read aloud in every market.", "the reading aloud"),
        ],
        day: &[
            "On the day of accounts each of them asks {count} people what they are owed, and pays it in work.",
            "For one day a year the smallest child in each town is its judge, and the judgments stand.",
        ],
        began: "With {more} gone and nobody to pay the clerks, {founder} of {town} kept the books anyway, and {the} grew up around the desk.",
        grave: "with every debt paid, and it took the heirs {count} years",
    },
    Theme {
        cause: Cause::Well,
        marks: &["Cold Spring", "Second Cup", "Blind Well", "Dry Digging"],
        things: &["Well", "Second Cup", "Spring"],
        gods: &["{n} of the Well", "the One Who Drinks Last", "the Face in the Water"],
        sacred: &[
            "The first pilgrims came to {town} because {founder} had looked into the well there in {year} and seen {god} looking up, a little annoyed.",
            "The spring at {town} stopped when somebody lied to {god}, and has run since {year}, when {founder} told it the truth for {count} days.",
        ],
        duty: &[
            Rule("Whoever draws water draws a second cup, and offers it to the nearest person, whoever that is.", "the second cup"),
            Rule("Questions are written on leaves and dropped in the well, and a keeper answers one a month, by lot.", "the questions on leaves"),
            Rule("Each of them digs once where there is no water, for the use of whoever comes next.", "the dry digging"),
        ],
        forbid: &[
            Rule("No mirror may hang where it faces a bed.", "the rule about mirrors"),
            Rule("Water may not be sold, nor the way to it.", "the ban on selling water"),
            Rule("Nobody may ask twice.", "the ban on asking twice"),
        ],
        day: &[
            "On the longest day the well is emptied by hand, and everyone sees what was at the bottom.",
            "In a dry year they carry water to the next town over, and are not always thanked.",
        ],
        began: "The shrine at {town} got a keeper, {founder}, who had things to say, and {the} began.",
        grave: "beside the well, with a cup",
    },
];

/// How one that broke away tells of what it holds sacred, {parent} being the other's name.
pub(super) const SACRED_AGAIN: [&str; 4] = [
    "{god} is theirs as much as anyone's, they say, but it was {founder} of {town} who heard aright, in {year}.",
    "They hold to {god} and to {founder} of {town}, who read the old words over again in {year} and found that half had been left out.",
    "What {parent} {are:tells|tell} of {god} they tell too, all but the ending, which {founder} put right at {town} in {year}.",
    "{god} moved house in {year}, by their account, and lives at {town}, where {founder} opened the door.",
];
pub(super) const QUARREL: [&str; 6] = [
    "They left {parent} over {more}, which {elder} never asked of anyone, they say.",
    "Of {parent} they say that {are:it|they} kept {more} and forgot the reason.",
    "They call {parent} the elder sister, and will not eat with {are:it|them} because of {more}.",
    "To them {parent} {are:is|are} honest but wrong about {more}, which is worse than lying.",
    "They have dropped {more}, and tell children that {parent} {are:keeps|keep} it out of spite.",
    "Nothing makes one of them angrier than to be asked about {more}, on which {parent} {are:was|were} right, as some of the old ones will admit.",
];

pub(super) const REVELATION: [&str; 3] = [
    "{founder} of {town} began to teach {the}, and the first to listen were those with least to lose.",
    "{the} began at {town} with {founder} and {count} others, in a room over a stable.",
    "People came to {town} to laugh at {founder}, and enough of them stayed to be called {the}.",
];
pub(super) const SPLIT_BY_BORDER: [&str; 3] = [
    "With {us} free of {them}, the keepers there would no longer answer to {holy}, and {the} broke from {parent}.",
    "{founder} told the new court of {us} that {god} had never cared for {them}, and {the} {is:was|were} the faith of the country by winter.",
    "A new border ran between {town} and {holy}, and {the} {is:was|were} what {parent} became on the far side of it.",
];
pub(super) const SPLIT_BY_DISTANCE: [&str; 3] = [
    "It had been years since anyone came to {town} from {holy}, and {founder} taught {the} there with nobody to say otherwise.",
    "Letters from {holy} took so long to reach {town} that {founder} began answering them unasked, which is how {the} began.",
    "Keepers sent from {holy} found {town} already following {founder}, and went home to tell {parent} about {the}.",
];
pub(super) const SPLIT: [&str; 3] = [
    "{founder} of {town} quarreled with {parent} over {more}, and {the} went {is:its|their} own way.",
    "{the} broke from {parent} at {town}, where {founder} had given up {more} and nobody was the worse for it.",
    "The keepers of {parent} locked {founder} out at {town}, and the crowd in the yard became {the}.",
];
pub(super) const CONVERSION: [&str; 5] = [
    "{lord} of {us} took up {the}, and the court at {town} followed within the week.",
    "{the} came to rule in {us} when {lord} stood up in the hall at {town} and said it aloud.",
    "{lord} of {us} had a keeper of {the} for a nurse, and made it the faith of the country.",
    "The council of {us} heard the keepers of {the} at {town} for {count} days, and voted for them on the last.",
    "{us} took {the} for its own after most of its people had, and {lord} was thanked for it.",
];
pub(super) const CONVERSION_FROM: [&str; 5] = [
    "{lord} of {us} gave up {parent} for {the}, and its old keepers had until winter to leave {town}.",
    "{us} went over from {parent} to {the}, and {lord} paid for both feasts that year.",
    "{lord} of {us} asked the keepers of {parent} and {the} to argue it out at {town}, and sided with {the}.",
    "At {town} the signs of {parent} came down and those of {the} went up, by order of {lord} of {us}.",
    "{lord} married into {the}, and {us}, which had held to {parent}, was told to be glad.",
];
pub(super) const BURNED: [&str; 4] = [
    "Soldiers of {us} burned the house of {the} at {town}, and some of them helped put it out.",
    "{us} stabled horses in the hall of {the} at {town}, and people there still spit when they tell it.",
    "The keepers of {the} at {town} hid what was sacred before {us} came in, and died without saying where.",
    "Officers of {us} sold the lamps and roof lead of {the} at {town} to pay the army.",
];
pub(super) const PILGRIMAGE: [&str; 3] = [
    "The first pilgrims of {the} walked from {more} to {town}, {count} days, and the inns along the way have been full ever since.",
    "A widow from {more} walked {count} days to {town} on behalf of {the}, and the next year forty people went with her.",
    "{the} began to ask {is:its|their} people to see {town} once before they died, and the road from {more} was mended for it.",
];
pub(super) const COUNCIL: [&str; 3] = [
    "Keepers of {the} from {count} towns met at {town} to agree about {more}, and argued for a month.",
    "At {town} {the} wrote {is:its|their} rules down at last, and {more} went in by a single vote.",
    "A council of {the} at {town} sat all summer over {more}, and sent everyone home with a different answer.",
];
pub(super) const HOLY_LOST: [&str; 3] = [
    "{town}, where {the} began, passed to {us}, which let pilgrims in for one day a year.",
    "With {town} in the hands of {us}, the pilgrims of {the} had to pay to see where it began.",
    "{us} held {town} now, and put a guard on the holy place of {the}, who was soon a believer.",
];
pub(super) const DEATH: [&str; 2] = [
    "{founder}, who had begun {the}, died at {town} and asked to be buried {more}.",
    "{the} lost {is:its|their} founder: {founder} died at {town}, and was buried {more}.",
];
pub(super) const FADED: [&str; 4] = [
    "The last who kept {the} died at {town}, and nobody was sure what to do with the keys.",
    "{the} {is:was|were} heard of no more after the old keeper at {town} died.",
    "The house of {the} at {town} was sold for a granary, and that was the end of it.",
    "Nobody came to the feast of {the} at {town}, and it was not held again.",
];
