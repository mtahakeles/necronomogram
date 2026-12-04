/** Short background on nomograms, the certificate and related tools. */
export function About() {
  return (
    <section className="panel about">
      <h2>About</h2>
      <h3>What is a nomogram?</h3>
      <p>
        A nomogram is a chart that computes. Maurice d&apos;Ocagne gave the method its name in 1899; for most of the
        twentieth century alignment charts were how engineers, navigators and doctors evaluated formulas: lay a
        straightedge across the scales and read the answer where it crosses. Calculators made them disappear. Points
        nomograms survived in medicine, where a printed chart is still handed to clinicians for cancer and cardiac risk.
      </p>
      <h3>How the certificate is computed</h3>
      <p>
        We resample 10,000 patient profiles from the analysed data. For each one we read the chart the way a person
        would: every mark (a value on a scale, a crossing on a pivot line, the final reading) is moved by an independent
        Normal error with a standard deviation of 0.5 mm along its axis, and the straight lines are drawn through the
        moved marks. The reading is compared with the exact model prediction. The certificate reports the median, the
        95th percentile and the worst error, in percentage points. With no error the chart and the model agree to 1e-9;
        property-based tests check that on random models with 2 to 6 predictors.
      </p>
      <h3>Related work</h3>
      <p>
        <code>rms::nomogram</code> in R, DynNom and simpleNomo draw points nomograms from fitted models. PyNomo draws
        alignment charts from formulas. None of them reports how accurately a person can read the chart. Necronomogram
        does both chart types from data in the browser and measures that reading error.
      </p>
    </section>
  );
}
