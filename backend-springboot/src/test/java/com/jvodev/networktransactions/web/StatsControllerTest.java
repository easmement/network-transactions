package com.jvodev.networktransactions.web;

import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

import com.jvodev.networktransactions.IntegrationTestBase;

class StatsControllerTest extends IntegrationTestBase {

    @Test
    void requestsPerHourDefaultsTo48HourlyBuckets() throws Exception {
        mvc.perform(get("/api/stats/requests-per-hour"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(48)))
                .andExpect(jsonPath("$[0].hour").exists())
                .andExpect(jsonPath("$[0].count", greaterThanOrEqualTo(0)));
    }

    @Test
    void requestsPerHourCanBeFilteredByClient() throws Exception {
        mvc.perform(get("/api/stats/requests-per-hour").param("hours", "72").param("clientId", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(72)));
    }

    @Test
    void requestsPerHourClampsTheRange() throws Exception {
        mvc.perform(get("/api/stats/requests-per-hour").param("hours", "0"))
                .andExpect(jsonPath("$", hasSize(1)));
        mvc.perform(get("/api/stats/requests-per-hour").param("hours", "100000"))
                .andExpect(jsonPath("$", hasSize(24 * 31)));
    }

    @Test
    void summaryReportsTotals() throws Exception {
        mvc.perform(get("/api/stats/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clientCount").value(SEEDED_CLIENTS))
                .andExpect(jsonPath("$.transactionCount").value(SEEDED_TRANSACTIONS))
                .andExpect(jsonPath("$.failureCount", greaterThan(0)))
                .andExpect(jsonPath("$.totalBytes", greaterThan(0)))
                .andExpect(jsonPath("$.averageLatencyMs", greaterThan(0.0)));
    }

    @Test
    void allowsCorsPreflightFromTheAngularDevServer() throws Exception {
        mvc.perform(options("/api/clients")
                        .header("Origin", "http://localhost:4200")
                        .header("Access-Control-Request-Method", "DELETE"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:4200"));
    }

    @Test
    void rejectsCorsPreflightFromOtherOrigins() throws Exception {
        mvc.perform(options("/api/clients")
                        .header("Origin", "http://evil.example")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isForbidden());
    }
}
