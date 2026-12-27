/**
 * Provides holiday dates for specific country, region and subregion names + flags.
 *
 * 2 letter country codes and regions from https://en.wikipedia.org/wiki/ISO_3166-2
 * currently Europe + US, CA, AU:
 * AT,BE,HR,BG,CY,CZ,DK,EE,FI,FR,DE,GR,HU,IE,IT,LV,LT,LU,MT,NL,PL,PT,RO,SK,SI,ES,SE,GB,US,CA,AU
 *
 * https://github.com/commenthol/date-holidays#holiday-object
 * https://github.com/commenthol/date-holidays-parser/blob/master/docs/Holidays.md
 *
 * @asset(qxex/date-holidays/dist/umd.min.js)
 * @ignore Holidays
 * @ignore Temporal
 * @ignore Intl.DateTimeFormat
 */
qx.Class.define("qxex.util.HolidayDateManager", {
  type: "singleton",
  extend: qx.core.Object,
  include: qx.locale.MTranslation,

  construct() {
    this.__idToIdx = {
      country: 0,
      state: 1,
      region: 2
    };

    this.__args = [];
    this.__lazyLoadLibrary(this.__init, this);
  },

  statics: {
    dynScriptUrls: ["qxex/date-holidays/dist/umd.min.js"], //https://unpkg.com/date-holidays@4.0.1/dist/umd.min.js"]

    /** Countries offered for selection, we have flags for these in qxex/region-flags (the former reduced date-holidays build) */
    supportedCountries: ["AD", "AT", "AU", "BE", "BG", "CA", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GB", "GR", "HR", "HU", "IE",
      "IS", "IT", "LI", "LT", "LU", "LV", "MC", "MT", "NL", "NO", "PL", "PT", "RO", "SE", "SI", "SK", "SM", "US", "VA"]
  },

  events: {
    initialized: "qx.event.type.Event",
    changeLocation: "qx.event.type.Event"
  },

  members: {
    __libraryLoaded: false,
    __args: null,
    __idToIdx: null,
    hd: null,

    /**
     * Timezone adapter for date-holidays 4 without Temporal API, same results as its Temporal adapter
     * (verified for all timezones of supportedCountries including all daylight saving switches).
     * @return {{toTimezone: function(string, string): Date, fromTimezone: function(Date, string): Object}}
     */
    __createIntlTimezoneAdapter() {
      var formatterCache = {};
      var getFormatter = function (timeZone) {
        var formatter = formatterCache[timeZone];
        if (!formatter) {
          formatter = formatterCache[timeZone] = new Intl.DateTimeFormat("en-US", {
            timeZone: timeZone,
            hourCycle: "h23",
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "numeric",
            minute: "numeric",
            second: "numeric"
          });
        }
        return formatter;
      };

      // Date -> wall clock time in timeZone
      var fromTimezone = function (date, timeZone) {
        var parts = getFormatter(timeZone).formatToParts(date);
        var res = {};
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type != "literal") res[parts[i].type] = parseInt(parts[i].value, 10);
        }
        if (res.hour == 24) res.hour = 0; // some engines format midnight as 24
        return {year: res.year, month: res.month, day: res.day, hour: res.hour, minute: res.minute, second: res.second};
      };

      // offset of timeZone (local - utc) in millis at the given epoch millis
      var offsetAt = function (millis, timeZone) {
        var seconds = Math.floor(millis / 1000) * 1000;
        var w = fromTimezone(new Date(seconds), timeZone);
        return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - seconds;
      };

      // "2026-03-29 02:30:00" wall clock time in timeZone -> Date, like Temporal "compatible":
      // a time in the spring gap moves forward, an ambiguous autumn time takes the earlier instant
      var toTimezone = function (str, timeZone) {
        var m = /^(-?\d+)-(\d+)-(\d+)(?:[ T](\d+):(\d+)(?::(\d+)(?:\.(\d+))?)?)?$/.exec(String(str).trim());
        if (!m) return new Date(NaN);
        var millis = m[7] ? parseInt((m[7] + "00").substring(0, 3), 10) : 0;
        var local = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), millis);
        var DAY = 86400000;
        var offsetBefore = offsetAt(local - DAY, timeZone);
        var offsetAfter = offsetAt(local + DAY, timeZone);
        var candidates = [];
        [offsetBefore, offsetAfter].forEach(function (offset) {
          var instant = local - offset;
          if (offsetAt(instant, timeZone) == offset && candidates.indexOf(instant) < 0) candidates.push(instant);
        });
        if (candidates.length) return new Date(Math.min.apply(null, candidates));
        return new Date(local - offsetBefore);
      };

      return Object.freeze({toTimezone: toTimezone, fromTimezone: fromTimezone});
    },

    __lazyLoadLibrary(callback, tthis) {
      var urls = this.self(arguments).dynScriptUrls;
      if (!this.__libraryLoaded) {
        var dynLoader = new qx.util.DynamicScriptLoader(urls);
        dynLoader.addListenerOnce("ready", () => {
          console.log("all scripts have been loaded!");
          this.__libraryLoaded = true;
          callback.call(tthis); //1st call
        });

        dynLoader.addListener("failed", function (e) {
          var data = e.getData();
          console.log("failed to load " + data.script);
        });
        dynLoader.start();
      } else {
        callback.call(tthis); //all other calls
      }
    },

    __init() {
      var territory = qx.locale.Manager.getInstance().getTerritory().toUpperCase() || "DE";
      this.__args = [territory];
      //if(typeof Holidays == "undefined") return;
      var HolidaysClass = Holidays.default || Holidays; // date-holidays >= 3 UMD exports {default: Holidays}
      var intlTimezoneAdapter = null;
      if (typeof Temporal == "undefined") {
        // date-holidays 4 needs the Temporal API (Chrome/Edge >= 144, Firefox >= 139), not yet in Safari
        this.warn("No Temporal API in this browser (Safari?), date-holidays uses the slower Intl.DateTimeFormat fallback. Remove __createIntlTimezoneAdapter() when all browsers support Temporal");
        intlTimezoneAdapter = this.__createIntlTimezoneAdapter();
        HolidaysClass.defaultTimezoneAdapter = intlTimezoneAdapter;
      }
      this.hd = new HolidaysClass();
      if (intlTimezoneAdapter) {
        // init() without opts.timezoneAdapter falls back to the Temporal adapter, so always pass ours
        var initOriginal = this.hd.init;
        this.hd.init = function (country, state, region, opts) {
          var withAdapter = function (o) {
            return Object.assign({timezoneAdapter: intlTimezoneAdapter}, o);
          };
          // same argument handling as date-holidays: the options are the first object which is not a location
          if (region && typeof region == "object") region = withAdapter(region);
          else if (state && typeof state == "object") state = withAdapter(state);
          else if (country && typeof country == "object" && !("country" in country)) country = withAdapter(country);
          else opts = withAdapter(opts);
          return initOriginal.call(this, country, state, region, opts);
        };
      }
      var getCountriesAll = this.hd.getCountries;
      var supportedCountries = qxex.util.HolidayDateManager.supportedCountries;
      this.hd.getCountries = function (lang) {
        var all = getCountriesAll.call(this, lang) || {};
        var supported = {};
        supportedCountries.forEach(function (country) {
          if (all[country]) supported[country] = all[country];
        });
        return supported;
      };
      var countries = this.hd.getCountries();
      var chosenCountry = countries[territory];
      if (!chosenCountry) {
        console.log(territory + "does not exist in holidays");
      } else {
        console.log("getting holidays for " + territory + " " + chosenCountry);
      }
      this.hd.init(this.getLocation("country"));
      this.fireEvent("initialized");
    },

    /**
     *
     * @param {String} id
     * @param {any} value
     * @returns
     */
    setLocation(id, value) {
      var idx = this.__idToIdx[id];
      this.__args[idx] = value;
      for (var i = idx + 1; i < this.__args.length; i++) {
        //if id==country, set state and region = null
        //if id==state, set region = null
        this.__args[i] = null;
      }
      this.hd.init.apply(this.hd, this.__args);
      this.fireEvent("changeLocation");
      return idx;
    },

    getLocation(id) {
      return this.__args[this.__idToIdx[id]];
    },

    __formatDate(date) {
      var fmt = qx.locale.Date.getDateFormat("medium", qx.locale.Manager.getInstance().getLocale());
      fmt = "EE " + fmt;
      var df = new qx.util.format.DateFormat(fmt);
      var str = df.format(date);

      if (typeof Holidays == "undefined") return str;
      var holiday = this.hd.isHoliday(date);
      if (holiday) {
        str = "<b>" + str + " (" + holiday[0].name + ")</b>";
      }
      return str;
    },

    formatHoliday(date) {
      var str = "";
      if (typeof Holidays == "undefined" || !this.hd) {
        return " [holiday loading]";
      }
      var holiday = this.hd.isHoliday(date);
      if (holiday) {
        str = "<b>" + str + " (" + holiday[0].name + ")</b>";
      }
      return str;
    },

    runAsync(callback, tthis) {
      if (this.__libraryLoaded) {
        callback.call(tthis);
      } else {
        this.addListenerOnce("initialized", () => {
          callback.call(tthis);
        });
      }
    },

    formatDateAsync(date, callback, tthis) {
      if (this.__libraryLoaded) {
        callback.call(tthis, this.__formatDate(date));
      } else {
        this.addListenerOnce("initialized", () => {
          callback.call(tthis, this.__formatDate(date));
        });
      }
    }
  }
});
