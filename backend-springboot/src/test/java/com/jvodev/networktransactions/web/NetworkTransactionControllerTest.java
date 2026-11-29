package com.jvodev.networktransactions.web;

import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.lessThanOrEqualTo;
import static org.hamcrest.Matchers.notNullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import com.jayway.jsonpath.JsonPath;
import com.jvodev.networktransactions.IntegrationTestBase;

class NetworkTransactionControllerTest extends IntegrationTestBase {

    private static final String NEW_TX = """
            {"clientId":1,"timestamp":"2026-01-15T10:30:00","protocol":"HTTPS",
             "destinationHost":"API.CloudNimbus.example","destinationIp":"203.0.113.10","destinationPort":443,
             "bytesSent":1200,"bytesReceived":64000,"latencyMs":85,"status":"SUCCESS"}""";

    private String createAndGetId() throws Exception {
        String body = mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content(NEW_TX))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return String.valueOf(JsonPath.<Number>read(body, "$.id"));
    }

    @Test
    void listsFirstPageNewestFirstByDefault() throws Exception {
        mvc.perform(get("/api/transactions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(25)))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(25))
                .andExpect(jsonPath("$.totalElements").value(SEEDED_TRANSACTIONS))
                .andExpect(jsonPath("$.totalPages").value(34))
                .andExpect(jsonPath("$.content[0].clientHostname", notNullValue()));
    }

    @Test
    void pagesAndSortsByJoinedClientHostname() throws Exception {
        mvc.perform(get("/api/transactions").param("page", "1").param("size", "5")
                        .param("sort", "client.hostname,asc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.content", hasSize(5)))
                .andExpect(jsonPath("$.content[*].clientHostname",
                        everyItem(is("cam-jade-07.security.orbitalforge.example"))));
    }

    @Test
    void filtersByClientStatusProtocolAndDestination() throws Exception {
        mvc.perform(get("/api/transactions").param("clientId", "3").param("size", "100"))
                .andExpect(jsonPath("$.content[*].clientId", everyItem(is(3))));
        mvc.perform(get("/api/transactions").param("status", "TIMEOUT").param("size", "100"))
                .andExpect(jsonPath("$.totalElements", greaterThan(0)))
                .andExpect(jsonPath("$.content[*].status", everyItem(is("TIMEOUT"))));
        mvc.perform(get("/api/transactions").param("protocol", "DNS").param("size", "100"))
                .andExpect(jsonPath("$.content[*].protocol", everyItem(is("DNS"))));
        mvc.perform(get("/api/transactions").param("destination", "VAULTBOX").param("size", "100"))
                .andExpect(jsonPath("$.totalElements", greaterThan(0)))
                .andExpect(jsonPath("$.content[*].destinationHost", everyItem(containsString("vaultbox"))));
        // blank destination is ignored
        mvc.perform(get("/api/transactions").param("destination", "  "))
                .andExpect(jsonPath("$.totalElements").value(SEEDED_TRANSACTIONS));
    }

    @Test
    void getsOneTransaction() throws Exception {
        mvc.perform(get("/api/transactions/1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(1))
                .andExpect(jsonPath("$.clientId", notNullValue()));
    }

    @Test
    void returns404ForUnknownTransaction() throws Exception {
        mvc.perform(get("/api/transactions/999999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("Transaction 999999 not found"));
    }

    @Test
    void createsTransaction() throws Exception {
        mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content(NEW_TX))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.clientId").value(1))
                .andExpect(jsonPath("$.clientHostname").value("ws-atlas-014.hq.orbitalforge.example"))
                .andExpect(jsonPath("$.timestamp").value("2026-01-15T10:30:00"))
                .andExpect(jsonPath("$.destinationHost").value("api.cloudnimbus.example"))
                .andExpect(jsonPath("$.destinationIp").value("203.0.113.10"))
                .andExpect(jsonPath("$.destinationPort").value(443))
                .andExpect(jsonPath("$.bytesSent").value(1200))
                .andExpect(jsonPath("$.bytesReceived").value(64000))
                .andExpect(jsonPath("$.latencyMs").value(85))
                .andExpect(jsonPath("$.protocol").value("HTTPS"))
                .andExpect(jsonPath("$.status").value("SUCCESS"));
    }

    @Test
    void defaultsTimestampToNowWhenMissing() throws Exception {
        mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content("""
                        {"clientId":2,"protocol":"SSH","destinationHost":"git.codequarry.example",
                         "destinationPort":22,"bytesSent":10,"bytesReceived":20,"latencyMs":5,"status":"RESET"}"""))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.timestamp", notNullValue()));
    }

    @Test
    void rejectsInvalidTransaction() throws Exception {
        mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content("""
                        {"clientId":1,"protocol":"HTTPS","destinationHost":"x.example","destinationPort":0,
                         "bytesSent":-1,"bytesReceived":0,"latencyMs":0,"status":"SUCCESS"}"""))
                .andExpect(status().isBadRequest());
    }

    @Test
    void returns404ForUnknownClientOnCreate() throws Exception {
        mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON)
                        .content(NEW_TX.replace("\"clientId\":1", "\"clientId\":9999")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("DNS client 9999 not found"));
    }

    @Test
    void updatesTransaction() throws Exception {
        String id = createAndGetId();
        mvc.perform(put("/api/transactions/" + id).contentType(MediaType.APPLICATION_JSON)
                        .content(NEW_TX.replace("\"SUCCESS\"", "\"TIMEOUT\"").replace("85", "30000")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("TIMEOUT"))
                .andExpect(jsonPath("$.latencyMs").value(30000));
    }

    @Test
    void returns404WhenUpdatingUnknownTransaction() throws Exception {
        mvc.perform(put("/api/transactions/999999").contentType(MediaType.APPLICATION_JSON).content(NEW_TX))
                .andExpect(status().isNotFound());
    }

    @Test
    void deletesTransaction() throws Exception {
        String id = createAndGetId();
        mvc.perform(delete("/api/transactions/" + id)).andExpect(status().isNoContent());
        mvc.perform(get("/api/transactions/" + id)).andExpect(status().isNotFound());
    }

    @Test
    void returns404WhenDeletingUnknownTransaction() throws Exception {
        mvc.perform(delete("/api/transactions/999999")).andExpect(status().isNotFound());
    }

    @Test
    void pageSizeIsCappedByDefaults() throws Exception {
        mvc.perform(get("/api/transactions").param("size", "5000"))
                .andExpect(jsonPath("$.content.length()", lessThanOrEqualTo(2000)));
    }
}
